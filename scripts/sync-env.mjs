/**
 * @fileoverview Script prebuild/prestart que verifica en servidor la presencia de
 * variables críticas sin inyectar valores ni IDs de `.env`/Netlify dentro del bundle
 * compilado de Angular (`dist/`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadServerEnv } from '../netlify/functions/lib/env-loader.mjs';

const rootDir = process.cwd();
const outputPath = path.join(rootDir, 'src', 'environments', 'environment.generated.ts');
const env = loadServerEnv(rootDir);

// Ninguna variable de entorno (ni IDs ni llaves) se embebe en el cliente compilado;
// Angular consulta todo dinámicamente vía `/api/*` en runtime.
const fileContent = `// Archivo generado automáticamente por scripts/sync-env.mjs (cero variables embebidas).
export const envConfig = {
  apiBaseUrl: '/api',
} as const;
`;

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, fileContent, 'utf8');
console.log(
  `[sync-env] Preflight OK (Gemini: ${env.geminiApiKey ? 'configurado' : 'pendiente'}, Sheets ID: ${env.googleSheetsId ? 'configurado' : 'pendiente'})`,
);
