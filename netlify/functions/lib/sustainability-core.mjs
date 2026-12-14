/**
 * @fileoverview Núcleo compartido por las Netlify Functions (`/api/analyze`, `/api/registro`,
 * `/api/supervisores`). Centraliza normalización, emparejamiento difuso Tienda -> Supervisor,
 * lectura/escritura autenticada con Google Sheets v4 y llamadas estructuradas a Gemini API.
 */
import { tokenManager } from './google-auth.mjs';

/** Valor estándar cuando la grabación no menciona ninguna tienda Juan Valdez®. */
const NO_STORE_SENTINEL = 'Sin tienda mencionada';

/** Prefijos y términos genéricos excluidos durante la comparación difusa de tiendas. */
const STORE_NOISE_WORDS = new Set([
  'tienda',
  'tiendas',
  'tjv',
  'tvj',
  'jv',
  'punto',
  'sucursal',
  'sede',
  'local',
  'juan',
  'valdez',
  'cafe',
  'cc',
  'centro',
  'comercial',
  'de',
  'la',
  'el',
  'los',
  'las',
  'del',
  'en',
]);

/** Zona horaria institucional por defecto (Colombia, UTC-5) frente a contenedores Netlify en UTC. */
const DEFAULT_TIME_ZONE = 'America/Bogota';

/** Rellena números < 10 con cero inicial (2 dígitos) para fechas e IDs. */
function pad2(value) {
  return String(value).padStart(2, '0');
}

/**
 * Extrae año, mes, día, hora, minuto y segundo en la zona horaria indicada
 * (usando `America/Bogota` por defecto para evitar desfases UTC en AWS Lambda / Netlify).
 */
function getZonedDateParts(date = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  let validTimeZone = DEFAULT_TIME_ZONE;
  if (typeof timeZone === 'string' && timeZone.trim()) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() });
      validTimeZone = timeZone.trim();
    } catch {
      validTimeZone = DEFAULT_TIME_ZONE;
    }
  }

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: validTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const map = Object.fromEntries(
    formatter.formatToParts(date).map((part) => [part.type, part.value]),
  );

  return {
    year: map.year || String(date.getFullYear()),
    month: map.month || pad2(date.getMonth() + 1),
    day: map.day || pad2(date.getDate()),
    hour: map.hour || pad2(date.getHours()),
    minute: map.minute || pad2(date.getMinutes()),
    second: map.second || pad2(date.getSeconds()),
  };
}

/** Construye una respuesta HTTP `Response` estándar en formato JSON UTF-8. */
export function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** Formatea una fecha estrictamente como `AAAA/MM/DD:HH:MM:SS` en hora local (Colombia por defecto). */
export function formatFechaProcafecol(date = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  const parts = getZonedDateParts(date, timeZone);
  return `${parts.year}/${parts.month}/${parts.day}:${parts.hour}:${parts.minute}:${parts.second}`;
}

/** Genera un ID único secuencial diario (`JV-SOST-AAAAMMDD-NNN`) alineado a la fecha local. */
export function generateReportId(date, existingReports = [], timeZone = DEFAULT_TIME_ZONE) {
  const parts = getZonedDateParts(date, timeZone);
  const datePart = `${parts.year}${parts.month}${parts.day}`;
  const prefix = `JV-SOST-${datePart}-`;

  let maxSequence = 0;
  for (const report of existingReports) {
    if (!report?.id?.startsWith(prefix)) continue;
    const suffix = Number.parseInt(report.id.slice(prefix.length), 10);
    if (!Number.isNaN(suffix) && suffix > maxSequence) {
      maxSequence = suffix;
    }
  }

  return `${prefix}${String(maxSequence + 1).padStart(3, '0')}`;
}

/**
 * Normaliza el nombre de tienda devuelto por Gemini, homologando variaciones vacías o
 * erratas (ej. "sin tineda mencionada") hacia el valor canónico `Sin tienda mencionada`.
 */
export function normalizeMentionedStore(rawStore) {
  const trimmed = (rawStore ?? '').trim();
  if (!trimmed) return NO_STORE_SENTINEL;

  const normalized = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const emptyIndicators = new Set([
    'sin tienda mencionada',
    'sin tineda mencionada',
    'sin tienda',
    'no mencionada',
    'no se menciona',
    'no se menciono tienda',
    'no se menciono ninguna',
    'no se menciono ninguna tienda',
    'ninguna',
    'ninguna tienda',
    'n a',
    'na',
    'null',
    'desconocida',
    'no aplica',
    'sin especificar',
  ]);

  if (!normalized || emptyIndicators.has(normalized)) {
    return NO_STORE_SENTINEL;
  }
  return trimmed;
}

/** Indica si una cadena representa ausencia de tienda mencionada. */
export function isNoStoreMentioned(storeName) {
  return normalizeMentionedStore(storeName) === NO_STORE_SENTINEL;
}

/** Normaliza encabezados de Google Sheets eliminando acentos y espacios duplicados. */
function normalizeHeader(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Prepara un nombre de tienda para comparación difusa (opcionalmente filtrando ruido operativo). */
export function normalizeStoreText(value, stripNoise = true) {
  const base = String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/c\.?\s*c\.?/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripNoise) return base;

  const filtered = base
    .split(' ')
    .filter((token) => token.length > 0 && !STORE_NOISE_WORDS.has(token));

  return filtered.length > 0 ? filtered.join(' ') : base;
}

/** Calcula la distancia de edición de Levenshtein entre dos cadenas normalizadas. */
function levenshteinDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = Array.from({ length: n + 1 }, (_, i) => i);
  const curr = new Array(n + 1);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) {
      prev[j] = curr[j];
    }
  }
  return prev[n];
}

/** Calcula similitud [0..1] combinando igualdad, inclusión de subcadenas, Jaccard y Levenshtein. */
function computeStoreSimilarity(queryNorm, candidateNorm) {
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 1;

  if (
    queryNorm.length >= 3 &&
    candidateNorm.length >= 3 &&
    (candidateNorm.includes(queryNorm) || queryNorm.includes(candidateNorm))
  ) {
    const shorter = Math.min(queryNorm.length, candidateNorm.length);
    const longer = Math.max(queryNorm.length, candidateNorm.length);
    return 0.86 + 0.13 * (shorter / longer);
  }

  const queryTokens = new Set(queryNorm.split(' ').filter(Boolean));
  const candidateTokens = new Set(candidateNorm.split(' ').filter(Boolean));
  let intersection = 0;
  for (const token of queryTokens) {
    if (candidateTokens.has(token)) intersection++;
  }
  const union = new Set([...queryTokens, ...candidateTokens]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  const maxLen = Math.max(queryNorm.length, candidateNorm.length);
  const editRatio = maxLen > 0 ? 1 - levenshteinDistance(queryNorm, candidateNorm) / maxLen : 0;

  return Math.max(jaccard * 0.92, editRatio);
}

/** Resuelve el supervisor correspondiente a una tienda dentro de la pestaña `Supervisores`. */
export function lookupSupervisorInDirectory(mentionedStore, directory, isSheetsConfigured) {
  if (isNoStoreMentioned(mentionedStore)) {
    return {
      supervisorTienda: 'No aplica (sin tienda mencionada)',
      status: 'no-store',
    };
  }

  if (directory.length === 0) {
    return {
      supervisorTienda: isSheetsConfigured
        ? 'Directorio Supervisores vacío'
        : 'Pendiente conectar Google Sheets',
      status: isSheetsConfigured ? 'not-found-in-sheet' : 'sheet-not-configured',
    };
  }

  const rawQuery = normalizeStoreText(mentionedStore, false);
  const strippedQuery = normalizeStoreText(mentionedStore, true);

  let bestEntry = null;
  let bestScore = 0;

  for (const entry of directory) {
    const rawCandidate = normalizeStoreText(entry.tienda, false);
    const strippedCandidate = entry.normalizedTienda || normalizeStoreText(entry.tienda, true);

    if (rawQuery === rawCandidate || (strippedQuery && strippedQuery === strippedCandidate)) {
      return {
        supervisorTienda: entry.supervisor,
        status: 'matched',
        matchedSheetStoreName: entry.tienda,
        matchConfidence: 1,
        ciudad: entry.ciudad || undefined,
        correo: entry.correo || undefined,
        gerente: entry.gerente || undefined,
        operador: entry.operador || undefined,
      };
    }

    const score = Math.max(
      computeStoreSimilarity(rawQuery, rawCandidate),
      computeStoreSimilarity(strippedQuery, strippedCandidate),
    );

    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (bestEntry && bestScore >= 0.68) {
    return {
      supervisorTienda: bestEntry.supervisor,
      status: 'matched',
      matchedSheetStoreName: bestEntry.tienda,
      matchConfidence: Number(bestScore.toFixed(2)),
      ciudad: bestEntry.ciudad || undefined,
      correo: bestEntry.correo || undefined,
      gerente: bestEntry.gerente || undefined,
      operador: bestEntry.operador || undefined,
    };
  }

  return {
    supervisorTienda: 'No encontrado en Google Sheets',
    status: 'not-found-in-sheet',
  };
}

/** Convierte la matriz de valores de `Supervisores` (`A:F`) en entradas limpias y deduplicadas. */
export function mapRowsToStoreSupervisors(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const firstRow = rows[0].map(normalizeHeader);
  const findOptHeader = (candidates) =>
    firstRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const detectedTiendaIdx = findOptHeader(['tienda', 'sede', 'punto', 'store']);
  const detectedSupervisorIdx = findOptHeader(['supervisor', 'responsable', 'lider']);
  const detectedCiudadIdx = findOptHeader(['ciudad', 'city', 'municipio']);
  const detectedCorreoIdx = findOptHeader(['correo', 'email', 'mail']);
  const detectedGerenteIdx = findOptHeader(['gerente', 'manager', 'jefe']);
  const detectedOperadorIdx = findOptHeader(['operador', 'operator', 'franquicia']);

  let tiendaCol = 0;
  let supervisorCol = 1;
  let ciudadCol = 2;
  let correoCol = 3;
  let gerenteCol = 4;
  let operadorCol = 5;
  let startIndex = 0;

  if (detectedTiendaIdx !== -1 || detectedSupervisorIdx !== -1) {
    tiendaCol = detectedTiendaIdx !== -1 ? detectedTiendaIdx : 0;
    supervisorCol = detectedSupervisorIdx !== -1 ? detectedSupervisorIdx : tiendaCol === 0 ? 1 : 0;
    ciudadCol = detectedCiudadIdx !== -1 ? detectedCiudadIdx : 2;
    correoCol = detectedCorreoIdx !== -1 ? detectedCorreoIdx : 3;
    gerenteCol = detectedGerenteIdx !== -1 ? detectedGerenteIdx : 4;
    operadorCol = detectedOperadorIdx !== -1 ? detectedOperadorIdx : 5;
    startIndex = 1;
  }

  const entries = [];
  const seen = new Set();

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const tienda = String(row[tiendaCol] ?? '').trim();
    const supervisor = String(row[supervisorCol] ?? '').trim();
    const ciudad = String(row[ciudadCol] ?? '').trim();
    const correo = String(row[correoCol] ?? '').trim();
    const gerente = String(row[gerenteCol] ?? '').trim();
    const operador = String(row[operadorCol] ?? '').trim();
    if (!tienda) continue;

    const dedupeKey = tienda.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    entries.push({
      tienda,
      supervisor: supervisor || 'Sin supervisor registrado',
      ciudad,
      correo,
      gerente,
      operador,
      normalizedTienda: normalizeStoreText(tienda, true),
    });
  }

  return entries;
}

/** Divide la columna `SIGUIENTES PASOS` en elementos individuales ordenados. */
function splitSiguientesPasosText(raw) {
  const clean = String(raw ?? '').trim();
  if (!clean) return [];

  const byDelimiter = clean.includes('\n')
    ? clean.split(/\r?\n+/)
    : clean.includes(' | ')
      ? clean.split(/\s*\|\s*/)
      : [clean];

  return byDelimiter
    .map((line) => line.replace(/^\d+[.)\-]\s*/, '').trim())
    .filter(Boolean);
}

/** Transforma las filas de `Registro` de Google Sheets en objetos `SustainabilityReport` (orden reciente primero). */
export function mapRowsToRegistroReports(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const headers = rows[0].map(normalizeHeader);
  const hasHeader =
    headers.some((h) => h === 'id' || h.includes('fecha') || h.includes('tran')) ||
    headers.some((h) => h.includes('tienda'));

  const findCol = (candidates, fallback) => {
    if (!hasHeader) return fallback;
    const idx = headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));
    return idx !== -1 ? idx : fallback;
  };

  const idCol = findCol(['id'], 0);
  const fechaCol = findCol(['fecha'], 1);
  const transCol = findCol(['tran'], 2);
  const resumenCol = findCol(['resumen'], 3);
  const pasosCol = findCol(['siguientes', 'pasos'], 4);
  const tiendaCol = findCol(['tienda'], 5);
  const supCol = findCol(['supervisor'], 6);
  const ciudadCol = findCol(['ciudad', 'city'], 7);
  const correoCol = findCol(['correo', 'email', 'mail'], 8);
  const gerenteCol = findCol(['gerente', 'manager'], 9);
  const operadorCol = findCol(['operador', 'operator'], 10);

  const startIndex = hasHeader ? 1 : 0;
  const reports = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const id = String(row[idCol] ?? '').trim();
    const fecha = String(row[fechaCol] ?? '').trim();
    const transcripcion = String(row[transCol] ?? '').trim();
    const resumen = String(row[resumenCol] ?? '').trim();
    const pasosRaw = String(row[pasosCol] ?? '').trim();
    const tiendaRaw = String(row[tiendaCol] ?? '').trim();
    const supervisorRaw = String(row[supCol] ?? '').trim();
    const ciudad = String(row[ciudadCol] ?? '').trim() || undefined;
    const correo = String(row[correoCol] ?? '').trim() || undefined;
    const gerente = String(row[gerenteCol] ?? '').trim() || undefined;
    const operador = String(row[operadorCol] ?? '').trim() || undefined;

    if (!id && !fecha && !transcripcion && !resumen) continue;

    const tienda = normalizeMentionedStore(tiendaRaw);
    const noStore = isNoStoreMentioned(tienda);

    reports.push({
      id: id || `SHEET-ROW-${i + 1}`,
      fecha: fecha || 'Sin fecha',
      transcripcion,
      resumen,
      siguientesPasos: splitSiguientesPasosText(pasosRaw),
      tienda,
      supervisorTienda:
        supervisorRaw || (noStore ? 'No aplica (sin tienda mencionada)' : 'Sin supervisor'),
      supervisorMatchStatus: noStore
        ? 'no-store'
        : supervisorRaw &&
            !supervisorRaw.toLowerCase().includes('no encontrado') &&
            !supervisorRaw.toLowerCase().includes('pendiente')
          ? 'matched'
          : 'not-found-in-sheet',
      ciudad,
      correo,
      gerente,
      operador,
      categoriaSostenibilidad: 'Sostenibilidad Procafecol',
      prioridad: 'Media',
      audioFileName: 'Google Sheets · Registro',
      modelUsed: 'Gemini IA',
      sheetsSyncStatus: 'synced',
    });
  }

  return reports.reverse();
}

/** Normaliza alias de tipos MIME comunes (m4a/wav/ogg) a los aceptados por Gemini Audio API. */
export function sanitizeAudioMimeType(mimeType, fileName) {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base.startsWith('audio/')) return base;

  const ext = String(fileName || '').split('.').pop()?.toLowerCase();
  const extMap = {
    mp3: 'audio/mp3',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
    webm: 'audio/webm',
    m4a: 'audio/mp4',
    mp4: 'audio/mp4',
    aac: 'audio/aac',
    flac: 'audio/flac',
  };
  return (ext && extMap[ext]) || 'audio/mp3';
}

/** Lee un rango de Google Sheets API v4 autenticando mediante Cuenta de Servicio. */
export async function readSheetValues(env, range) {
  if (!env.googleSheetsId) {
    throw new Error(
      'Falta GOOGLE_SHEETS_ID en el archivo .env o en variables de entorno de Netlify.',
    );
  }
  const token = await tokenManager.getAccessToken(
    env.serviceAccountEmail,
    env.serviceAccountPrivateKey,
  );
  const url =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.googleSheetsId)}` +
    `/values/${encodeURIComponent(range)}`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(
      `Error Google Sheets (${response.status}): ${payload?.error?.message || 'Verifica permisos de Editor para la Cuenta de Servicio y que Google Sheets API esté habilitada.'}`,
    );
  }
  return payload.values || [];
}

/**
 * Lee simultáneamente las pestañas `Supervisores` y `Registro` usando `values:batchGet`
 * (una sola petición HTTP + un solo token) con fallback tolerante si una pestaña falla.
 */
export async function readDirectoryAndRegistro(env) {
  if (!env.googleSheetsId) {
    throw new Error(
      'Falta GOOGLE_SHEETS_ID en el archivo .env o en variables de entorno de Netlify.',
    );
  }

  const supRange = `${env.supervisorsSheetName}!A:F`;
  const regRange = `${env.registroSheetName}!A:K`;
  const token = await tokenManager.getAccessToken(
    env.serviceAccountEmail,
    env.serviceAccountPrivateKey,
  );

  const url =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.googleSheetsId)}` +
    `/values:batchGet?ranges=${encodeURIComponent(supRange)}&ranges=${encodeURIComponent(regRange)}`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = await response.json();

  if (response.ok && Array.isArray(payload?.valueRanges)) {
    const supValues = payload.valueRanges[0]?.values || [];
    const regValues = payload.valueRanges[1]?.values || [];
    return {
      directory: mapRowsToStoreSupervisors(supValues),
      existingReports: mapRowsToRegistroReports(regValues),
      sheetsWarning: null,
    };
  }

  // Fallback paralelo por pestaña si una hoja fue renombrada o no existe aún.
  const [supRes, regRes] = await Promise.allSettled([
    readSheetValues(env, supRange),
    readSheetValues(env, regRange),
  ]);

  const directory =
    supRes.status === 'fulfilled' ? mapRowsToStoreSupervisors(supRes.value) : [];
  const existingReports =
    regRes.status === 'fulfilled' ? mapRowsToRegistroReports(regRes.value) : [];
  const sheetsWarning =
    supRes.status === 'rejected'
      ? supRes.reason instanceof Error
        ? supRes.reason.message
        : 'Error leyendo Supervisores.'
      : null;

  return { directory, existingReports, sheetsWarning };
}

/** Inserta una nueva fila en la pestaña `Registro` respetando sus 11 columnas (`A:K`). */
export async function appendRegistroRow(env, report) {
  if (!env.googleSheetsId) {
    throw new Error(
      'Falta GOOGLE_SHEETS_ID en el archivo .env o en variables de entorno de Netlify.',
    );
  }
  const token = await tokenManager.getAccessToken(
    env.serviceAccountEmail,
    env.serviceAccountPrivateKey,
  );
  const pasosJoined = (report.siguientesPasos || [])
    .map((step, idx) => `${idx + 1}. ${step}`)
    .join('\n');

  const rowValues = [
    report.id,
    report.fecha,
    report.transcripcion,
    report.resumen,
    pasosJoined,
    report.tienda,
    report.supervisorTienda,
    report.ciudad || '',
    report.correo || '',
    report.gerente || '',
    report.operador || '',
  ];

  const range = `${env.registroSheetName}!A:K`;
  const url =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.googleSheetsId)}` +
    `/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [rowValues] }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(
      `Error guardando en "${env.registroSheetName}" (${response.status}): ${payload?.error?.message || 'Verifica permiso de Editor para la Cuenta de Servicio.'}`,
    );
  }
}

/**
 * Envía el audio codificado en Base64 junto con el catálogo de `Supervisores` a Gemini API
 * (`generativelanguage.googleapis.com/v1beta`) exigiendo JSON estructurado vía `responseSchema`.
 */
export async function callGeminiAudio(env, { audioBase64, mimeType, fileName }, storeDirectory) {
  if (!env.geminiApiKey) {
    throw new Error('Falta GEMINI_API_KEY en el archivo .env o en variables de entorno.');
  }

  const cleanMimeType = sanitizeAudioMimeType(mimeType, fileName);
  const storeCatalogLines =
    storeDirectory.length > 0
      ? storeDirectory
          .slice(0, 800)
          .map((entry) => {
            const contextParts = [
              entry.ciudad,
              entry.operador && entry.operador.toLowerCase() !== 'propia' ? entry.operador : '',
            ].filter(Boolean);
            return contextParts.length > 0
              ? `- ${entry.tienda} (${contextParts.join(' · ')})`
              : `- ${entry.tienda}`;
          })
          .join('\n')
      : '';

  const catalogInstruction = storeCatalogLines
    ? `
CATÁLOGO OFICIAL DE TIENDAS JUAN VALDEZ (obtenido de la pestaña "${env.supervisorsSheetName}" de Google Sheets, con ciudad y operador de referencia cuando aplica):
${storeCatalogLines}

REGLA CRÍTICA PARA IDENTIFICAR LA TIENDA ("tienda"):
- Escucha atentamente si el hablante menciona una tienda, sede, centro comercial, aeropuerto, ciudad o punto de venta de Juan Valdez (por ejemplo: dice "Aeropuerto Cúcuta 2" -> "TJV AEROP CUCUTA 2"; dice "Diagonal Santander" -> "TJV DIAGONAL SANTAN"; dice "Cineco Molinos en Medellín" -> "CINECO MOLINOS MEDELLIN"; dice "Ventura" -> "TJV VENTURA").
- Si la tienda mencionada coincide con alguna del catálogo oficial (aunque omitan prefijos como TJV/TVJ/Tienda/Juan Valdez, mencionen la ciudad o tengan ligeras variaciones ortográficas/abreviaturas), devuelve ÚNICAMENTE el código/nombre oficial exacto antes del paréntesis (ej. "TJV AEROP CUCUTA 2", sin incluir la ciudad entre paréntesis).
- Si mencionan una tienda que NO está en el catálogo, devuelve el nombre de la tienda tal como se dijo en el audio.
- Si NO se menciona ninguna tienda en el audio, devuelve EXACTAMENTE: "Sin tienda mencionada". Nunca inventes ni asumas una tienda.`
    : `
REGLA CRÍTICA PARA IDENTIFICAR LA TIENDA ("tienda"):
- Extrae el nombre exacto de la tienda Juan Valdez mencionada en el audio.
- Si NO se menciona ninguna tienda en el audio, devuelve EXACTAMENTE: "Sin tienda mencionada".`;

  const systemInstruction = `Eres el agente de Inteligencia Artificial oficial del Área de Sostenibilidad de Procafecol S.A. (Juan Valdez®).

TU MISIÓN Y CONTEXTO OPERATIVO:
Procesas notas de voz y reportes de audio grabados desde teléfonos móviles por supervisores y profesionales del Área de Sostenibilidad de Procafecol durante sus visitas a tiendas Juan Valdez®, documentando incidencias ambientales/operativas o el estado general de sostenibilidad de cada tienda (gestión de residuos sólidos, separación en fuente, aprovechamiento de borra de café, vasos reutilizables, empaques compostables, eficiencia de agua y energía, mantenimiento de puntos ecológicos y cultura sostenible).

TAREA QUE DEBES REALIZAR AL RECIBIR EL AUDIO:
1. Escuchar el audio completo de principio a fin y generar su transcripción literal fiel ("transcripcion").
2. Redactar un resumen ejecutivo claro ("resumen") pensado para registrarse en la hoja "${env.registroSheetName}" del área de Sostenibilidad Procafecol (2 a 4 oraciones directas con los hechos clave).
3. Definir entre 2 y 5 acciones concretas y priorizadas ("siguientesPasos") que indiquen qué debe hacerse a continuación según lo reportado en el audio.
4. Identificar con máxima precisión la tienda visitada o mencionada en el audio ("tienda").
5. Clasificar el eje temático ("categoriaSostenibilidad") y nivel de prioridad ("prioridad": "Alta", "Media" o "Baja").
${catalogInstruction}

FORMATO DE SALIDA:
Responde ÚNICAMENTE con un objeto JSON válido que cumpla exactamente el esquema JSON configurado (sin Markdown, sin texto adicional).`;

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      transcripcion: { type: 'STRING' },
      resumen: { type: 'STRING' },
      siguientesPasos: { type: 'ARRAY', items: { type: 'STRING' } },
      tienda: { type: 'STRING' },
      categoriaSostenibilidad: { type: 'STRING' },
      prioridad: { type: 'STRING', enum: ['Alta', 'Media', 'Baja'] },
    },
    required: [
      'transcripcion',
      'resumen',
      'siguientesPasos',
      'tienda',
      'categoriaSostenibilidad',
      'prioridad',
    ],
  };

  // En modelos Gemini 2.5 Flash desactivar thinkingBudget evita varios segundos extra de latencia y timeouts HTTP en Netlify.
  const disableThinking =
    /gemini-2\.5/i.test(env.geminiModel) && !/pro/i.test(env.geminiModel);

  const buildRequestBody = (withThinkingZero) => ({
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: cleanMimeType, data: audioBase64 } },
          {
            text: 'Analiza este audio de Sostenibilidad Procafecol y devuelve el JSON con transcripcion, resumen, siguientesPasos, tienda, categoriaSostenibilidad y prioridad.',
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema,
      ...(withThinkingZero ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  });

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.geminiModel)}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

  let response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildRequestBody(disableThinking)),
    signal: AbortSignal.timeout(52_000),
  });
  let payload = await response.json();

  // Si un modelo personalizado rechaza `thinkingConfig`, reintentar automáticamente sin ese campo.
  if (
    !response.ok &&
    disableThinking &&
    response.status === 400 &&
    /thinking/i.test(String(payload?.error?.message || ''))
  ) {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildRequestBody(false)),
      signal: AbortSignal.timeout(52_000),
    });
    payload = await response.json();
  }

  if (!response.ok) {
    throw new Error(
      `Error Gemini API (${response.status}): ${payload?.error?.message || 'Verifica GEMINI_API_KEY.'}`,
    );
  }

  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Gemini devolvió una respuesta vacía para este audio.');
  }

  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);

  const priorityRaw = String(parsed.prioridad ?? '').toLowerCase();
  const prioridad = priorityRaw.includes('alta')
    ? 'Alta'
    : priorityRaw.includes('baja')
      ? 'Baja'
      : 'Media';

  return {
    transcripcion: String(parsed.transcripcion || '').trim() || 'No se detectó voz transcribible.',
    resumen: String(parsed.resumen || '').trim() || 'Sin resumen disponible.',
    siguientesPasos: Array.isArray(parsed.siguientesPasos)
      ? parsed.siguientesPasos.map((s) => String(s).trim()).filter(Boolean)
      : [],
    tienda: normalizeMentionedStore(parsed.tienda),
    categoriaSostenibilidad:
      String(parsed.categoriaSostenibilidad || '').trim() || 'Sostenibilidad Procafecol',
    prioridad,
  };
}
