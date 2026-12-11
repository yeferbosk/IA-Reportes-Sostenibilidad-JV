import { loadServerEnv } from './lib/env-loader.mjs';
import {
  appendRegistroRow,
  jsonResponse,
  mapRowsToRegistroReports,
  readSheetValues,
} from './lib/sustainability-core.mjs';

/**
 * `GET / POST /api/registro`
 * Lista los reportes almacenados en la pestaña `Registro` o agrega una fila pendiente.
 */
export default async (req) => {
  try {
    const env = loadServerEnv();

    if (req.method === 'POST') {
      const report = await req.json();
      await appendRegistroRow(env, report);
      return jsonResponse(200, { ok: true });
    }

    const rows = await readSheetValues(env, `${env.registroSheetName}!A:G`);
    const reports = mapRowsToRegistroReports(rows);
    return jsonResponse(200, { reports });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Error accediendo a Registro.',
    });
  }
};
