import { loadServerEnv } from './lib/env-loader.mjs';
import {
  appendRegistroRow,
  callGeminiAudio,
  formatFechaProcafecol,
  generateReportId,
  jsonResponse,
  lookupSupervisorInDirectory,
  mapRowsToRegistroReports,
  mapRowsToStoreSupervisors,
  readSheetValues,
} from './lib/sustainability-core.mjs';

/**
 * `POST /api/analyze`
 * Flujo completo serverless:
 * 1. Obtiene el catálogo vivo de tiendas (`Supervisores`).
 * 2. Envía el audio + listado a Gemini API solicitando salida JSON estructurada.
 * 3. Genera `ID` secuencial y `FECHA` (`AAAA/MM/DD:HH:MM:SS`), cruza `SUPERVISOR TIENDA`
 *    y registra la fila automáticamente en la pestaña `Registro`.
 */
export default async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Método no permitido. Usa POST.' });
  }

  try {
    const env = loadServerEnv();
    const body = await req.json();

    if (!body?.audioBase64) {
      return jsonResponse(400, { error: 'No se recibió contenido de audio (audioBase64).' });
    }

    let directory = [];
    let existingReports = [];
    let sheetsWarning = null;

    // 1. Leer catálogo vivo de tiendas y supervisores antes de invocar a Gemini.
    try {
      const supRows = await readSheetValues(env, `${env.supervisorsSheetName}!A:B`);
      directory = mapRowsToStoreSupervisors(supRows);
    } catch (err) {
      sheetsWarning = err instanceof Error ? err.message : 'Error leyendo Supervisores.';
    }

    // 2. Analizar el audio con Gemini 2.5 Flash usando el catálogo para normalizar la tienda.
    const analysis = await callGeminiAudio(env, body, directory);

    // 3. Consultar registros previos para asignar un consecutivo diario JV-SOST-AAAAMMDD-NNN sin colisiones.
    try {
      const regRows = await readSheetValues(env, `${env.registroSheetName}!A:G`);
      existingReports = mapRowsToRegistroReports(regRows);
    } catch {
      // Si falla lectura previa, el ID igual se genera con fecha/hora local.
    }

    const now = new Date();
    const id = generateReportId(now, existingReports);
    const fecha = formatFechaProcafecol(now);
    const lookup = lookupSupervisorInDirectory(
      analysis.tienda,
      directory,
      Boolean(env.serviceAccountPrivateKey),
    );
    const resolvedStore =
      lookup.status === 'matched' && lookup.matchedSheetStoreName
        ? lookup.matchedSheetStoreName
        : analysis.tienda;

    const report = {
      id,
      fecha,
      transcripcion: analysis.transcripcion,
      resumen: analysis.resumen,
      siguientesPasos: analysis.siguientesPasos,
      tienda: resolvedStore,
      supervisorTienda: lookup.supervisorTienda,
      supervisorMatchStatus: lookup.status,
      matchedSheetStoreName: lookup.matchedSheetStoreName,
      categoriaSostenibilidad: analysis.categoriaSostenibilidad,
      prioridad: analysis.prioridad,
      audioFileName: body.fileName || 'audio_tienda.mp3',
      audioDurationSeconds: body.durationSeconds,
      modelUsed: env.geminiModel,
      sheetsSyncStatus: 'pending',
    };

    try {
      await appendRegistroRow(env, report);
      report.sheetsSyncStatus = 'synced';
    } catch (err) {
      report.sheetsSyncStatus = 'error';
      report.sheetsSyncError =
        err instanceof Error ? err.message : 'Error guardando en Registro.';
      sheetsWarning = report.sheetsSyncError;
    }

    return jsonResponse(200, { report, warning: sheetsWarning });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Error interno analizando el audio.',
    });
  }
};
