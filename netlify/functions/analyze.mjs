import { loadServerEnv } from './lib/env-loader.mjs';
import {
  appendRegistroRow,
  callGeminiAudio,
  formatFechaProcafecol,
  generateReportId,
  jsonResponse,
  lookupSupervisorInDirectory,
  readDirectoryAndRegistro,
} from './lib/sustainability-core.mjs';

/**
 * `POST /api/analyze` (con Netlify Response Streaming NDJSON)
 *
 * Emite cabeceras HTTP 200 inmediatamente y transmite progreso línea por línea
 * (`sheets-directory`, `gemini`, `keepalive`, `sheets-save`, `done` / `error`),
 * evitando el timeout de respuesta inicial (502 Bad Gateway) al analizar audios largos:
 * 1. Lee `Supervisores` y `Registro` en una sola petición (`batchGet`).
 * 2. Envía el audio + listado a Gemini 2.5 Flash solicitando JSON estricto.
 * 3. Genera `ID` secuencial y `FECHA` (`AAAA/MM/DD:HH:MM:SS`), cruza `SUPERVISOR TIENDA`
 *    y guarda la fila automáticamente en la pestaña `Registro`.
 */
export default async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Método no permitido. Usa POST.' });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(400, { error: 'Cuerpo JSON inválido en /api/analyze.' });
  }

  if (!body?.audioBase64) {
    return jsonResponse(400, { error: 'No se recibió contenido de audio (audioBase64).' });
  }

  const encoder = new TextEncoder();
  let streamClosed = false;
  let keepaliveTimer = null;

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (payload) => {
        if (streamClosed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          streamClosed = true;
        }
      };

      keepaliveTimer = setInterval(() => {
        sendEvent({ stage: 'keepalive' });
      }, 3000);

      try {
        const env = loadServerEnv();

        // 1. Leer catálogo vivo Supervisores y Registro actual en una sola llamada batch.
        sendEvent({
          stage: 'sheets-directory',
          message: 'Consultando tiendas y supervisores en Google Sheets...',
        });

        let directory = [];
        let existingReports = [];
        let sheetsWarning = null;

        try {
          const sheetsData = await readDirectoryAndRegistro(env);
          directory = sheetsData.directory;
          existingReports = sheetsData.existingReports;
          sheetsWarning = sheetsData.sheetsWarning;
        } catch (err) {
          sheetsWarning =
            err instanceof Error ? err.message : 'Error leyendo Google Sheets.';
        }

        // 2. Analizar el audio con Gemini 2.5 Flash usando el catálogo para normalizar la tienda.
        sendEvent({
          stage: 'gemini',
          message: 'Transcribiendo y analizando audio con Gemini 2.5 Flash...',
        });
        const analysis = await callGeminiAudio(env, body, directory);

        const now = new Date();
        // Usa la zona horaria del dispositivo o America/Bogota por defecto (evita UTC+0 de Netlify).
        const id = generateReportId(now, existingReports, body.timeZone);
        const fecha = formatFechaProcafecol(now, body.timeZone);
        const lookup = lookupSupervisorInDirectory(
          analysis.tienda,
          directory,
          Boolean(env.serviceAccountPrivateKey),
        );
        const resolvedStore =
          lookup.status === 'matched' && lookup.matchedSheetStoreName
            ? lookup.matchedSheetStoreName
            : analysis.tienda;

        const reportedBy = String(body.reportedBy ?? '').trim();
        const reportedByRole = String(body.reportedByRole ?? '').trim() || undefined;

        const report = {
          id,
          fecha,
          transcripcion: analysis.transcripcion,
          resumen: analysis.resumen,
          siguientesPasos: analysis.siguientesPasos,
          tienda: resolvedStore,
          reportadoPor: reportedBy || 'Sin usuario asignado',
          reportadoPorCargo: reportedByRole,
          supervisorTienda: lookup.supervisorTienda,
          supervisorMatchStatus: lookup.status,
          matchedSheetStoreName: lookup.matchedSheetStoreName,
          ceco: lookup.ceco,
          ciudad: lookup.ciudad,
          regional: lookup.regional,
          segmento: lookup.segmento,
          formato: lookup.formato,
          correo: lookup.correo,
          gerente: lookup.gerente,
          operador: lookup.operador,
          categoriaSostenibilidad: analysis.categoriaSostenibilidad,
          prioridad: analysis.prioridad,
          audioFileName: body.fileName || 'audio_tienda.mp3',
          audioDurationSeconds: body.durationSeconds,
          modelUsed: env.geminiModel,
          sheetsSyncStatus: 'pending',
        };

        // 3. Persistir la nueva fila de 15 columnas (A:O) en la pestaña Registro.
        sendEvent({
          stage: 'sheets-save',
          message: 'Guardando reporte en la pestaña Registro de Google Sheets...',
        });

        try {
          await appendRegistroRow(env, report);
          report.sheetsSyncStatus = 'synced';
        } catch (err) {
          report.sheetsSyncStatus = 'error';
          report.sheetsSyncError =
            err instanceof Error ? err.message : 'Error guardando en Registro.';
          sheetsWarning = report.sheetsSyncError;
        }

        sendEvent({ stage: 'done', report, warning: sheetsWarning });
      } catch (err) {
        sendEvent({
          stage: 'error',
          error: err instanceof Error ? err.message : 'Error interno analizando el audio.',
        });
      } finally {
        if (keepaliveTimer) {
          clearInterval(keepaliveTimer);
          keepaliveTimer = null;
        }
        if (!streamClosed) {
          streamClosed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed by client disconnect.
          }
        }
      }
    },
    cancel() {
      streamClosed = true;
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
};
