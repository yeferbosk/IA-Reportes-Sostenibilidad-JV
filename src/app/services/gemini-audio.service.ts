import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AudioInputData,
  SustainabilityReport,
} from '../models/sustainability.models';

const MAX_INLINE_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB raw (~5.3 MB Base64, compatible con límite de 6 MB en Netlify Functions)

export interface ServerAnalyzeResponse {
  report: SustainabilityReport;
  warning?: string | null;
}

@Injectable({ providedIn: 'root' })
export class GeminiAudioService {
  private readonly http = inject(HttpClient);

  /**
   * Envía el audio a la función serverless (/api/analyze), la cual:
   * 1. Lee "Supervisores" desde Google Sheets usando la Cuenta de Servicio.
   * 2. Pasa el listado completo de tiendas + audio a Gemini API.
   * 3. Interpreta el JSON, cruza supervisor y guarda la fila en "Registro".
   */
  async analyzeAudio(audio: AudioInputData): Promise<ServerAnalyzeResponse> {
    if (audio.sizeBytes > MAX_INLINE_AUDIO_BYTES) {
      throw new Error(
        'El archivo supera los 4 MB permitidos para funciones Netlify. Usa un audio más corto o comprimido (MP3/M4A/OGG).',
      );
    }

    const audioBase64 = await this.blobToBase64(audio.blob);

    try {
      return await firstValueFrom(
        this.http.post<ServerAnalyzeResponse>('/api/analyze', {
          audioBase64,
          mimeType: audio.mimeType,
          fileName: audio.fileName,
          durationSeconds: audio.durationSeconds,
        }),
      );
    } catch (err) {
      throw new Error(this.describeError(err));
    }
  }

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

  private describeError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const serverMsg = (err.error as { error?: string } | undefined)?.error;
      if (serverMsg) return serverMsg;
      if (err.status === 0 || err.status === 504) {
        return 'Las funciones /api no están respondiendo en local. Inicia con "npm start".';
      }
      return `Error del servidor (${err.status}): ${err.message}`;
    }
    return err instanceof Error ? err.message : 'Error inesperado analizando el audio.';
  }
}
