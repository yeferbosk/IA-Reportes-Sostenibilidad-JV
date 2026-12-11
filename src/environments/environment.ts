/**
 * @fileoverview Configuración pública de entorno para compilaciones estándar/producción.
 *
 * Los valores se resuelven desde `environment.generated.ts` (autogenerado por
 * `scripts/sync-env.mjs`) y nunca incluyen credenciales privadas ni secretos de servidor.
 */
import { envConfig } from './environment.generated';

/** Parámetros públicos de la aplicación Angular expuestos en el bundle cliente. */
export const environment = {
  production: false,
  /** Modelo Gemini por defecto usado en análisis de audio. */
  geminiModel: envConfig.geminiModel || 'gemini-2.5-flash',
  /** ID del documento Google Sheets que almacena las pestañas Supervisores y Registro. */
  googleSheetsId:
    envConfig.googleSheetsId || '1eOIR8vvEu6YZegCdzRTxxAUEt95-GPidWNFIXMVg630',
  /** Nombre de la pestaña maestra con el catálogo de tiendas y supervisores. */
  supervisorsSheetName: envConfig.supervisorsSheetName || 'Supervisores',
  /** Nombre de la pestaña transaccional donde se persisten los reportes analizados. */
  registroSheetName: envConfig.registroSheetName || 'Registro',
};
