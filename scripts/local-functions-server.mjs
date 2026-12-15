/**
 * Adaptador HTTP ligero para ejecutar localmente los handlers Web Request/Response
 * de `netlify/functions/*.mjs` durante `npm start` sin requerir `netlify-cli`.
 */
import http from 'node:http';
import analyzeHandler from '../netlify/functions/analyze.mjs';
import healthHandler from '../netlify/functions/health.mjs';
import { loadServerEnv } from '../netlify/functions/lib/env-loader.mjs';
import { jsonResponse } from '../netlify/functions/lib/sustainability-core.mjs';
import registroHandler from '../netlify/functions/registro.mjs';
import supervisoresHandler from '../netlify/functions/supervisores.mjs';
import usuariosHandler from '../netlify/functions/usuarios.mjs';

/** Mapa de rutas locales que replica las redirecciones `/api/*` de `netlify.toml`. */
const ROUTES = new Map([
  ['/api/health', healthHandler],
  ['/api/supervisores', supervisoresHandler],
  ['/api/usuarios', usuariosHandler],
  ['/api/registro', registroHandler],
  ['/api/analyze', analyzeHandler],
]);

/** Acumula el cuerpo binario de una petición `IncomingMessage` de Node.js en un `Buffer`. */
function readBodyBuffer(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const initialEnv = loadServerEnv(process.cwd());

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const handler = ROUTES.get(url.pathname);

  if (!handler) {
    const notFound = jsonResponse(404, { error: 'Función no encontrada.' });
    res.writeHead(notFound.status, Object.fromEntries(notFound.headers.entries()));
    res.end(await notFound.text());
    return;
  }

  try {
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const bodyBuf = hasBody ? await readBodyBuffer(req) : undefined;
    const webReq = new Request(url.toString(), {
      method: req.method,
      headers: req.headers,
      body: hasBody ? bodyBuf : undefined,
    });

    const webRes = await handler(webReq);
    res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
    // Reenvía chunks de forma progresiva para soportar respuestas streaming (NDJSON) en local.
    if (webRes.body) {
      for await (const chunk of webRes.body) {
        res.write(chunk);
      }
      res.end();
    } else {
      res.end(await webRes.text());
    }
  } catch (err) {
    const errRes = jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Error ejecutando función local.',
    });
    res.writeHead(errRes.status, Object.fromEntries(errRes.headers.entries()));
    res.end(await errRes.text());
  }
});

server.listen(initialEnv.port, '127.0.0.1', () => {
  console.log(
    `[netlify-local-api] http://127.0.0.1:${initialEnv.port} (Cuenta de servicio: ${initialEnv.serviceAccountEmail || 'sin correo'}, credencial: ${initialEnv.serviceAccountSource || 'PENDIENTE'})`,
  );
});
