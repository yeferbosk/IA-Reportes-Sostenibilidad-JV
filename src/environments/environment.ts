/**
 * @fileoverview Configuración de entorno del cliente Angular para producción.
 *
 * No embebe identificadores, modelos ni credenciales de `.env` o Netlify: toda la
 * configuración operativa se resuelve en runtime mediante las funciones serverless `/api/*`.
 */
import { envConfig } from './environment.generated';

/** Parámetros públicos estáticos del cliente Angular. */
export const environment = {
  production: true,
  /** Prefijo relativo de las funciones Netlify (`/api/health`, `/api/analyze`, `/api/supervisores`, `/api/registro`). */
  apiBaseUrl: envConfig.apiBaseUrl,
};
