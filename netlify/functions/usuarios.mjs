import { loadServerEnv } from './lib/env-loader.mjs';
import {
  formatFechaProcafecol,
  jsonResponse,
  mapRowsToUsers,
  readSheetValues,
} from './lib/sustainability-core.mjs';

/**
 * `GET /api/usuarios`
 * Lee y normaliza las columnas `NOMBRE` y `CARGO` desde la pestaña `Usuarios`
 * de Google Sheets (`A:B`) para seleccionar quién reporta la novedad en sesión.
 */
export default async () => {
  try {
    const env = loadServerEnv();
    const rows = await readSheetValues(env, `${env.usersSheetName}!A:B`);
    const users = mapRowsToUsers(rows);
    return jsonResponse(200, {
      users,
      syncedAt: formatFechaProcafecol(new Date()),
      sourceLabel: `Cuenta de Servicio (${env.usersSheetName})`,
    });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Error leyendo Usuarios.',
    });
  }
};
