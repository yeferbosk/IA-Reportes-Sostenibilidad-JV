import { loadServerEnv } from './lib/env-loader.mjs';
import { jsonResponse } from './lib/sustainability-core.mjs';

/**
 * `GET /api/health`
 * Expone el estado de configuración de Gemini y la Cuenta de Servicio sin filtrar secretos.
 */
export default async () => {
  const env = loadServerEnv();
  return jsonResponse(200, {
    ok: true,
    geminiConfigured: Boolean(env.geminiApiKey),
    geminiModel: env.geminiModel,
    sheetsConfigured: Boolean(
      env.googleSheetsId && env.serviceAccountEmail && env.serviceAccountPrivateKey,
    ),
    serviceAccountEmail: env.serviceAccountEmail,
    hasPrivateKey: Boolean(env.serviceAccountPrivateKey),
    serviceAccountSource: env.serviceAccountSource,
    googleSheetsId: env.googleSheetsId,
    supervisorsSheetName: env.supervisorsSheetName,
    registroSheetName: env.registroSheetName,
    usersSheetName: env.usersSheetName,
  });
};
