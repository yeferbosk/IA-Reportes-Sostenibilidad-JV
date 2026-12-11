/**
 * @fileoverview Script prebuild/prestart que extrae únicamente metadatos públicos
 * no sensibles desde `.env` o variables de Netlify para generar
 * `src/environments/environment.generated.ts`. Las llaves secretas nunca llegan al cliente.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadServerEnv } from '../netlify/functions/lib/env-loader.mjs';

const rootDir = process.cwd();
const outputPath = path.join(rootDir, 'src', 'environments', 'environment.generated.ts');
const env = loadServerEnv(rootDir);

// Solo metadatos públicos no sensibles; las claves quedan en Netlify Functions / .env.
const publicMeta = {
  geminiModel: env.geminiModel || 'gemini-2.5-flash',
  googleSheetsId: env.googleSheetsId,
  supervisorsSheetName: env.supervisorsSheetName,
  registroSheetName: env.registroSheetName,
};

const fileContent = `// Archivo generado automáticamente por scripts/sync-env.mjs (sin secretos).
export const envConfig = ${JSON.stringify(publicMeta, null, 2)} as const;
`;

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, fileContent, 'utf8');
console.log('[sync-env] Metadatos sincronizados en src/environments/environment.generated.ts');
