import fs from 'node:fs';
import path from 'node:path';
import { normalizePemPrivateKey } from './google-auth.mjs';

/** Retira comillas envolventes simples o dobles frecuentes al copiar valores desde `.env`. */
function stripOuterQuotes(value) {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parsea un archivo `.env` respetando comillas y secuencias `\n` (necesarias para llaves RSA).
 */
export function parseDotEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value.replace(/\\n/g, '\n');
  }
  return result;
}

/**
 * Carga la configuración del servidor exclusivamente desde variables de entorno
 * (`Netlify.env`, `process.env` o `.env` local) sin requerir archivos `.json` en disco.
 */
export function loadServerEnv(rootDir = process.cwd()) {
  const envPath = path.join(rootDir, '.env');
  const fileVars = fs.existsSync(envPath)
    ? parseDotEnv(fs.readFileSync(envPath, 'utf8'))
    : {};

  const getVar = (key, fallback = '') => {
    const netlifyEnv = globalThis.Netlify?.env?.get?.(key);
    if (typeof netlifyEnv === 'string' && netlifyEnv.length > 0) {
      return stripOuterQuotes(netlifyEnv).replace(/\\+r?n/g, '\n').trim();
    }
    const fromProcess = process.env[key];
    if (typeof fromProcess === 'string' && fromProcess.length > 0) {
      return stripOuterQuotes(fromProcess).replace(/\\+r?n/g, '\n').trim();
    }
    const fromFile = fileVars[key];
    return typeof fromFile === 'string' && fromFile.length > 0 ? fromFile.trim() : fallback;
  };

  // Opción adicional si en Netlify/Vercel se pega el JSON completo en una sola variable de entorno.
  const rawJsonEnv = getVar('GOOGLE_SERVICE_ACCOUNT_JSON');
  let envJsonCreds = null;
  if (rawJsonEnv) {
    try {
      const parsed = JSON.parse(rawJsonEnv);
      if (parsed?.client_email && parsed?.private_key) {
        envJsonCreds = {
          clientEmail: String(parsed.client_email).trim(),
          privateKey: normalizePemPrivateKey(String(parsed.private_key)),
        };
      }
    } catch {
      // Ignore malformed JSON env var.
    }
  }

  const clientEmail =
    envJsonCreds?.clientEmail || getVar('GOOGLE_SERVICE_ACCOUNT_EMAIL');
  const privateKey = normalizePemPrivateKey(
    envJsonCreds?.privateKey || getVar('GOOGLE_PRIVATE_KEY'),
  );

  return {
    port: Number.parseInt(getVar('PORT', '3001'), 10) || 3001,
    geminiApiKey: getVar('GEMINI_API_KEY'),
    geminiModel: getVar('GEMINI_MODEL', 'gemini-2.5-flash'),
    // El ID del Sheet debe provenir exclusivamente de .env o Environment Variables en Netlify.
    googleSheetsId: getVar('GOOGLE_SHEETS_ID'),
    supervisorsSheetName: getVar('GOOGLE_SHEETS_SUPERVISORS_TAB', 'Supervisores'),
    registroSheetName: getVar('GOOGLE_SHEETS_REGISTRO_TAB', 'Registro'),
    usersSheetName: getVar('GOOGLE_SHEETS_USERS_TAB', 'Usuarios'),
    serviceAccountEmail: clientEmail,
    serviceAccountPrivateKey: privateKey,
    serviceAccountSource: envJsonCreds
      ? 'GOOGLE_SERVICE_ACCOUNT_JSON'
      : privateKey
        ? '.env / Environment Variables'
        : null,
  };
}
