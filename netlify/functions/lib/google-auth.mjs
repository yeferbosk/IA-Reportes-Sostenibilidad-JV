/**
 * @fileoverview Generador de aserciones JWT RS256 para autenticar Google Sheets API v4
 * usando únicamente módulos nativos de Node.js (`node:crypto`), compatible con Netlify Functions.
 */
import crypto from 'node:crypto';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

/**
 * Normaliza una llave privada PEM PKCS#8 proveniente de `.env` o Netlify UI:
 * elimina comillas envolventes (`"..."` / `\"...\"`), convierte secuencias literales
 * `\n` / `\\n` en saltos reales y reconstruye líneas Base64 de 64 caracteres para OpenSSL 3.
 */
export function normalizePemPrivateKey(rawKey) {
  if (typeof rawKey !== 'string') return '';
  let text = rawKey.trim();

  while (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")) ||
      (text.startsWith('`') && text.endsWith('`')))
  ) {
    text = text.slice(1, -1).trim();
  }

  text = text.replace(/\\+r?n/g, '\n').replace(/\r\n?/g, '\n').trim();

  const pemMatch = text.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/);
  if (pemMatch) {
    const label = pemMatch[1].trim();
    const base64Body = pemMatch[2].replace(/\s+/g, '');
    const wrappedBody = (base64Body.match(/.{1,64}/g) || []).join('\n');
    return `-----BEGIN ${label}-----\n${wrappedBody}\n-----END ${label}-----\n`;
  }

  return text;
}

/** Codifica texto o Buffer en Base64URL sin relleno (`=`), requerido por el estándar JWT. */
function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/**
 * Administra tokens OAuth 2.0 para Google Sheets API v4 firmando aserciones JWT RS256
 * con la llave privada PKCS#8 de la Cuenta de Servicio (sin dependencias externas).
 */
export class ServiceAccountTokenManager {
  #cachedToken = null;
  #expiresAtMs = 0;

  /**
   * Retorna un `access_token` vigente reutilizando el token en caché hasta 60s antes de expirar.
   */
  async getAccessToken(clientEmail, privateKey) {
    const normalizedKey = normalizePemPrivateKey(privateKey);
    if (!clientEmail || !normalizedKey) {
      throw new Error(
        'Falta la llave privada de la Cuenta de Servicio (GOOGLE_PRIVATE_KEY en .env o Netlify).',
      );
    }

    if (!normalizedKey.includes('-----BEGIN ') || !normalizedKey.includes('-----END ')) {
      throw new Error(
        'GOOGLE_PRIVATE_KEY no tiene formato PEM válido (-----BEGIN PRIVATE KEY----- ... -----END PRIVATE KEY-----). Revisa el valor pegado en Netlify.',
      );
    }

    const nowMs = Date.now();
    if (this.#cachedToken && nowMs < this.#expiresAtMs - 60_000) {
      return this.#cachedToken;
    }

    const nowSec = Math.floor(nowMs / 1000);
    const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = toBase64Url(
      JSON.stringify({
        iss: clientEmail,
        scope: SHEETS_SCOPE,
        aud: GOOGLE_TOKEN_URL,
        exp: nowSec + 3600,
        iat: nowSec,
      }),
    );

    const unsignedJwt = `${header}.${claimSet}`;
    let signature;
    try {
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(unsignedJwt);
      signer.end();
      signature = toBase64Url(signer.sign(normalizedKey));
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `No se pudo decodificar GOOGLE_PRIVATE_KEY (${detail}). Pega la propiedad "private_key" completa del JSON de Google Cloud en Netlify sin recortar encabezados ni caracteres.`,
      );
    }
    const assertion = `${unsignedJwt}.${signature}`;

    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    });

    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    const payload = await response.json();
    if (!response.ok || !payload?.access_token) {
      throw new Error(
        `Error autenticando Cuenta de Servicio Google (${response.status}): ${payload?.error_description || payload?.error || 'Verifica client_email y private_key.'}`,
      );
    }

    this.#cachedToken = payload.access_token;
    this.#expiresAtMs = nowMs + (Number(payload.expires_in) || 3600) * 1000;
    return this.#cachedToken;
  }
}

/** Instancia singleton compartida en memoria caliente por invocación serverless. */
export const tokenManager = new ServiceAccountTokenManager();
