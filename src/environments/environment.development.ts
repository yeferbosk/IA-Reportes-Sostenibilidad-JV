/**
 * @fileoverview Configuración de entorno del cliente Angular para desarrollo (`npm start`).
 *
 * No embebe identificadores ni credenciales de `.env`: las peticiones `/api/*` se
 * enrutan al servidor serverless local (`proxy.conf.json`).
 */
import { envConfig } from './environment.generated';

/** Parámetros públicos estáticos para desarrollo local. */
export const environment = {
  production: false,
  /** Prefijo relativo de las funciones serverless enrutadas mediante `proxy.conf.json`. */
  apiBaseUrl: envConfig.apiBaseUrl,
};
