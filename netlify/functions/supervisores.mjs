import { loadServerEnv } from './lib/env-loader.mjs';
import {
  formatFechaProcafecol,
  jsonResponse,
  mapRowsToStoreSupervisors,
  readSheetValues,
} from './lib/sustainability-core.mjs';

/**
 * `GET /api/supervisores`
 * Lee y normaliza las 10 columnas (`CECO`, `TIENDA`, `CIUDAD`, `Regional`, `SEGMENTO`,
 * `FORMATO ICG`, `SUPERVISOR`, `GERENTE`, `CORREO`, `OPERADOR`) desde `Supervisores!A:J`.
 */
export default async () => {
  try {
    const env = loadServerEnv();
    const rows = await readSheetValues(env, `${env.supervisorsSheetName}!A:J`);
    const entries = mapRowsToStoreSupervisors(rows);
    return jsonResponse(200, {
      entries,
      syncedAt: formatFechaProcafecol(new Date()),
      sourceLabel: `Cuenta de Servicio (${env.supervisorsSheetName})`,
    });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Error leyendo Supervisores.',
    });
  }
};
