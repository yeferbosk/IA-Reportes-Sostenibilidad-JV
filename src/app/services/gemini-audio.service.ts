import { Injectable, inject } from '@angular/core';
import {
  AudioInputData,
  SustainabilityReport,
} from '../models/sustainability.models';
import { UserSessionService } from './user-session.service';

/**
 * Límite de 4 MB crudos (~5.3 MB codificados en Base64) para mantenerse
 * por debajo del tope síncrono de 6 MB en Netlify Functions.
 */
const MAX_INLINE_AUDIO_BYTES = 4 * 1024 * 1024;

/** Respuesta final devuelta por `POST /api/analyze` tras analizar con Gemini y persistir en Sheets. */
export interface ServerAnalyzeResponse {
  report: SustainabilityReport;
  warning?: string | null;
}

/** Eventos NDJSON emitidos en streaming por `netlify/functions/analyze.mjs`. */
interface AnalyzeStreamEvent {
  stage: 'sheets-directory' | 'gemini' | 'sheets-save' | 'keepalive' | 'done' | 'error';
  message?: string;
  report?: SustainabilityReport;
  warning?: string | null;
  error?: string;
}

/**
 * Cliente Angular encargado de codificar el audio del dispositivo y enviarlo
 * al endpoint serverless `/api/analyze` (con soporte de respuesta streaming NDJSON)
 * sin exponer claves de Gemini en el navegador.
 */
@Injectable({ providedIn: 'root' })
export class GeminiAudioService {
  private readonly userSession = inject(UserSessionService);

  /**
   * Envía el audio a `/api/analyze` consumiendo el stream de progreso en vivo para
   * evitar timeouts de gateway (502) en grabaciones de larga duración.
   */
  async analyzeAudio(
    audio: AudioInputData,
    onProgress?: (statusText: string) => void,
  ): Promise<ServerAnalyzeResponse> {
    if (audio.sizeBytes > MAX_INLINE_AUDIO_BYTES) {
      throw new Error(
        'El archivo supera los 4 MB permitidos para funciones Netlify. Usa un audio más corto o comprimido (MP3/M4A/OGG).',
      );
    }

    const audioBase64 = await this.blobToBase64(audio.blob);
    const activeUser = this.userSession.selectedUser();

    let response: Response;
    try {
      response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: audio.mimeType,
          fileName: audio.fileName,
          durationSeconds: audio.durationSeconds,
          timeZone: this.resolveBrowserTimeZone(),
          reportedBy: activeUser?.nombre || '',
          reportedByRole: activeUser?.cargo || '',
        }),
      });
    } catch (err) {
      throw new Error(
        err instanceof Error
          ? `Error de red enviando el audio: ${err.message}`
          : 'No se pudo conectar con /api/analyze.',
      );
    }

    if (!response.ok) {
      throw new Error(await this.extractHttpFailure(response));
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/x-ndjson') && response.body) {
      return this.consumeNdjsonStream(response.body, onProgress);
    }

    // Respaldo para entornos sin stream legible o respuestas JSON directas.
    const rawText = await response.text();
    const lines = rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length === 1) {
      const single = JSON.parse(lines[0]) as AnalyzeStreamEvent & Partial<ServerAnalyzeResponse>;
      if (single.stage === 'error') {
        throw new Error(single.error || 'Error analizando el audio.');
      }
      if (single.report) {
        return { report: single.report, warning: single.warning };
      }
    }

    let resolved: ServerAnalyzeResponse | null = null;
    for (const line of lines) {
      const ev = JSON.parse(line) as AnalyzeStreamEvent;
      if (ev.stage === 'error') {
        throw new Error(ev.error || 'Error analizando el audio.');
      }
      if (ev.stage === 'done' && ev.report) {
        resolved = { report: ev.report, warning: ev.warning };
      }
    }

    if (!resolved) {
      throw new Error('Respuesta incompleta de /api/analyze.');
    }
    return resolved;
  }

  /** Lee eventos NDJSON línea a línea conforme llegan desde la función Netlify. */
  private async consumeNdjsonStream(
    body: ReadableStream<Uint8Array>,
    onProgress?: (statusText: string) => void,
  ): Promise<ServerAnalyzeResponse> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: ServerAnalyzeResponse | null = null;

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          const ev = JSON.parse(line) as AnalyzeStreamEvent;
          if (ev.stage === 'error') {
            throw new Error(ev.error || 'Error analizando el audio.');
          }
          if (ev.stage === 'done' && ev.report) {
            finalResult = { report: ev.report, warning: ev.warning };
          } else if (ev.message) {
            onProgress?.(ev.message);
          }
        }
      }

      const tail = (buffer + decoder.decode()).trim();
      if (tail) {
        const ev = JSON.parse(tail) as AnalyzeStreamEvent;
        if (ev.stage === 'error') {
          throw new Error(ev.error || 'Error analizando el audio.');
        }
        if (ev.stage === 'done' && ev.report) {
          finalResult = { report: ev.report, warning: ev.warning };
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!finalResult) {
      throw new Error(
        'La conexión con /api/analyze se cerró antes de recibir el reporte final.',
      );
    }
    return finalResult;
  }

  /** Obtiene la zona horaria IANA del dispositivo (Colombia por defecto si falla). */
  private resolveBrowserTimeZone(): string {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bogota';
    } catch {
      return 'America/Bogota';
    }
  }

  /**
   * Convierte un `Blob` binario del micrófono o selector de archivo a cadena Base64 pura
   * (sin el prefijo `data:<mime>;base64,`) usando `FileReader`.
   */
  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIndex = result.indexOf(',');
        if (commaIndex === -1) {
          reject(new Error('No se pudo codificar el audio en Base64.'));
          return;
        }
        resolve(result.slice(commaIndex + 1));
      };
      reader.onerror = () => {
        reject(new Error('Error leyendo el audio en el navegador.'));
      };
      reader.readAsDataURL(blob);
    });
  }

  /** Extrae mensajes legibles ante errores HTTP (400, 500, 502 o 504). */
  private async extractHttpFailure(response: Response): Promise<string> {
    try {
      const text = await response.text();
      if (text) {
        try {
          const parsed = JSON.parse(text) as { error?: string };
          if (parsed?.error) return parsed.error;
        } catch {
          // Ignorar HTML/texto plano de gateway y usar mensaje estándar por código HTTP.
        }
      }
    } catch {
      // Ignorar fallo leyendo cuerpo de error.
    }

    if (response.status === 502 || response.status === 504) {
      return `Tiempo límite o error de pasarela (${response.status}) en /api/analyze. Intenta con un audio más corto o verifica la clave de Gemini.`;
    }
    if (response.status === 404) {
      return 'Endpoint /api/analyze no encontrado. Si estás en local, inicia con "npm start".';
    }
    return `Error del servidor (${response.status}) en ${response.url}`;
  }
}
