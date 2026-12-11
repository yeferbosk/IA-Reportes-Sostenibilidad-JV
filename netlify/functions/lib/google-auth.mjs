/**
 * @fileoverview Generador de aserciones JWT RS256 para autenticar Google Sheets API v4
 * usando únicamente módulos nativos de Node.js (`node:crypto`), compatible con Netlify Functions.
 */
import crypto from 'node:crypto';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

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
    if (!clientEmail || !privateKey) {
      throw new Error(
        'Falta la llave privada de la Cuenta de Servicio (archivo JSON en la raíz o GOOGLE_PRIVATE_KEY en variables de entorno).',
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
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsignedJwt);
    signer.end();

    const signature = toBase64Url(signer.sign(privateKey));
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
