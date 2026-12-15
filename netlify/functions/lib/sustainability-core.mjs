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

/** Construye una respuesta de emparejamiento exitoso incluyendo todos los metadatos del punto operativo. */
function buildMatchedLookup(entry, confidence) {
  return {
    supervisorTienda: entry.supervisor,
    status: 'matched',
    matchedSheetStoreName: entry.tienda,
    matchConfidence: confidence,
    ceco: entry.ceco || undefined,
    ciudad: entry.ciudad || undefined,
    regional: entry.regional || undefined,
    segmento: entry.segmento || undefined,
    formato: entry.formato || undefined,
    correo: entry.correo || undefined,
    gerente: entry.gerente || undefined,
    operador: entry.operador || undefined,
  };
}

/** Resuelve el supervisor y metadatos operativos correspondientes en `Supervisores` (por nombre o CECO). */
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

  const cecoMatch = String(mentionedStore ?? '').match(/\b(\d{5,10})\b/);
  if (cecoMatch?.[1]) {
    const byCeco = directory.find(
      (entry) => entry.ceco && entry.ceco.trim() === cecoMatch[1],
    );
    if (byCeco) {
      return buildMatchedLookup(byCeco, 1);
    }
  }

  const rawQuery = normalizeStoreText(mentionedStore, false);
  const strippedQuery = normalizeStoreText(mentionedStore, true);

  let bestEntry = null;
  let bestScore = 0;

  for (const entry of directory) {
    const rawCandidate = normalizeStoreText(entry.tienda, false);
    const strippedCandidate = entry.normalizedTienda || normalizeStoreText(entry.tienda, true);

    if (rawQuery === rawCandidate || (strippedQuery && strippedQuery === strippedCandidate)) {
      return buildMatchedLookup(entry, 1);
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
    return buildMatchedLookup(bestEntry, Number(bestScore.toFixed(2)));
  }

  return {
    supervisorTienda: 'No encontrado en Google Sheets',
    status: 'not-found-in-sheet',
  };
}

/**
 * Convierte la matriz de `Supervisores` (`A:J`: `CECO`, `TIENDA`, `CIUDAD`, `Regional`,
 * `SEGMENTO`, `FORMATO ICG`, `SUPERVISOR`, `GERENTE`, `CORREO`, `OPERADOR`) en entradas limpias.
 */
export function mapRowsToStoreSupervisors(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const firstRow = rows[0].map(normalizeHeader);
  const findOptHeader = (candidates) =>
    firstRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const detectedCecoIdx = findOptHeader(['ceco', 'centro de costo', 'centro costo']);
  const detectedTiendaIdx = findOptHeader([
    'tienda',
    'punto operativo',
    'sede',
    'punto',
    'store',
  ]);
  const detectedCiudadIdx = findOptHeader(['ciudad', 'city', 'municipio']);
  const detectedRegionalIdx = findOptHeader(['regional', 'region']);
  const detectedSegmentoIdx = findOptHeader(['segmento', 'segment']);
  const detectedFormatoIdx = findOptHeader(['formato icg', 'formato', 'format']);
  const detectedSupervisorIdx = findOptHeader(['supervisor', 'responsable', 'lider']);
  const detectedGerenteIdx = findOptHeader(['gerente', 'manager', 'jefe']);
  const detectedCorreoIdx = findOptHeader(['correo', 'email', 'mail']);
  const detectedOperadorIdx = findOptHeader(['operador', 'operator', 'franquicia']);

  const hasHeader =
    detectedCecoIdx !== -1 || detectedTiendaIdx !== -1 || detectedSupervisorIdx !== -1;

  let cecoCol = 0;
  let tiendaCol = 1;
  let ciudadCol = 2;
  let regionalCol = 3;
  let segmentoCol = 4;
  let formatoCol = 5;
  let supervisorCol = 6;
  let gerenteCol = 7;
  let correoCol = 8;
  let operadorCol = 9;
  let startIndex = 0;

  if (hasHeader) {
    startIndex = 1;
    tiendaCol = detectedTiendaIdx !== -1 ? detectedTiendaIdx : 1;
    supervisorCol =
      detectedSupervisorIdx !== -1 ? detectedSupervisorIdx : tiendaCol === 0 ? 1 : 6;
    cecoCol = detectedCecoIdx;
    ciudadCol = detectedCiudadIdx;
    regionalCol = detectedRegionalIdx;
    segmentoCol = detectedSegmentoIdx;
    formatoCol = detectedFormatoIdx;
    gerenteCol = detectedGerenteIdx;
    correoCol = detectedCorreoIdx;
    operadorCol = detectedOperadorIdx;
  } else if (rows[0].length <= 6) {
    cecoCol = -1;
    tiendaCol = 0;
    supervisorCol = 1;
    ciudadCol = 2;
    regionalCol = -1;
    segmentoCol = -1;
    formatoCol = -1;
    correoCol = 3;
    gerenteCol = 4;
    operadorCol = 5;
  }

  const readCell = (row, idx) => (idx >= 0 ? String(row[idx] ?? '').trim() : '');

  const entries = [];
  const seen = new Set();

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const tienda = readCell(row, tiendaCol);
    if (!tienda) continue;

    const dedupeKey = tienda.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    entries.push({
      ceco: readCell(row, cecoCol),
      tienda,
      ciudad: readCell(row, ciudadCol),
      regional: readCell(row, regionalCol),
      segmento: readCell(row, segmentoCol),
      formato: readCell(row, formatoCol),
      supervisor: readCell(row, supervisorCol) || 'Sin supervisor registrado',
      gerente: readCell(row, gerenteCol),
      correo: readCell(row, correoCol),
      operador: readCell(row, operadorCol),
      normalizedTienda: normalizeStoreText(tienda, true),
    });
  }

  return entries;
}

/** Convierte la matriz de `Usuarios` (`A:B`: `NOMBRE`, `CARGO`) en lista limpia de perfiles. */
export function mapRowsToUsers(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const firstRow = rows[0].map(normalizeHeader);
  const findOptHeader = (candidates) =>
    firstRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const nombreIdx = findOptHeader(['nombre', 'usuario', 'persona', 'name']);
  const cargoIdx = findOptHeader(['cargo', 'rol', 'role', 'puesto']);
  const hasHeader = nombreIdx !== -1 || cargoIdx !== -1;

  const nombreCol = nombreIdx !== -1 ? nombreIdx : 0;
  const cargoCol = cargoIdx !== -1 ? cargoIdx : 1;
  const startIndex = hasHeader ? 1 : 0;

  const users = [];
  const seen = new Set();

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const nombre = String(row[nombreCol] ?? '').trim();
    const cargo = String(row[cargoCol] ?? '').trim();
    if (!nombre) continue;

    const dedupeKey = nombre.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    users.push({
      nombre,
      cargo: cargo || 'Equipo Sostenibilidad',
    });
  }

  return users;
}

/** Divide la columna `PASOS SUGERIDOS (IA)` en elementos individuales ordenados. */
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

/**
 * Transforma las filas de `Registro` (`A:O`) en objetos `SustainabilityReport` (orden reciente primero),
 * soportando también filas históricas del formato anterior.
 */
export function mapRowsToRegistroReports(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const headers = rows[0].map(normalizeHeader);
  const hasHeader =
    headers.some((h) => h === 'id' || h.includes('fecha') || h.includes('tran')) ||
    headers.some((h) => h.includes('punto operativo') || h.includes('tienda'));

  const findCol = (predicate, fallback) => {
    if (!hasHeader) return fallback;
    const idx = headers.findIndex(predicate);
    return idx !== -1 ? idx : -1;
  };
  const matchAny = (candidates) => (h) => candidates.some((c) => h === c || h.includes(c));

  const idCol = findCol((h) => h === 'id', 0);
  const fechaCol = findCol(matchAny(['fecha']), 1);
  const transCol = findCol(
    (h) => (h.startsWith('tran') || h === 'transcripcion' || h === 'trancripcion') && !h.includes('resumen'),
    2,
  );
  const tiendaCol = findCol(matchAny(['punto operativo', 'tienda']), 3);
  const reportadoCol = findCol(matchAny(['quien reporta', 'reportado por', 'usuario', 'reporta']), 4);
  const resumenCol = findCol(matchAny(['resumen']), 5);
  const pasosCol = findCol(matchAny(['pasos sugeridos', 'siguientes pasos', 'pasos', 'siguientes']), 6);
  const cecoCol = findCol(matchAny(['centro de costo', 'ceco']), 7);
  const ciudadCol = findCol(matchAny(['ciudad', 'city']), 8);
  const regionalCol = findCol(matchAny(['regional', 'region']), 9);
  const segmentoCol = findCol(matchAny(['segmento', 'segment']), 10);
  const formatoCol = findCol(matchAny(['formato', 'formato icg']), 11);
  const supCol = findCol(matchAny(['supervisor tienda', 'supervisor']), 12);
  const gerenteCol = findCol(matchAny(['gerente', 'manager']), 13);
  const correoCol = findCol(matchAny(['correo tienda', 'correo', 'email', 'mail']), 14);
  const operadorCol = hasHeader ? findCol(matchAny(['operador', 'operator']), -1) : -1;

  const readCell = (row, idx) => (idx >= 0 ? String(row[idx] ?? '').trim() : '');

  const startIndex = hasHeader ? 1 : 0;
  const reports = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const id = readCell(row, idCol);
    const fecha = readCell(row, fechaCol);
    const transcripcion = readCell(row, transCol);
    const resumen = readCell(row, resumenCol);
    const pasosRaw = readCell(row, pasosCol);
    const tiendaRaw = readCell(row, tiendaCol);
    const reportadoPor = readCell(row, reportadoCol) || undefined;
    const ceco = readCell(row, cecoCol) || undefined;
    const ciudad = readCell(row, ciudadCol) || undefined;
    const regional = readCell(row, regionalCol) || undefined;
    const segmento = readCell(row, segmentoCol) || undefined;
    const formato = readCell(row, formatoCol) || undefined;
    const supervisorRaw = readCell(row, supCol);
    const gerente = readCell(row, gerenteCol) || undefined;
    const correo = readCell(row, correoCol) || undefined;
    const operador = readCell(row, operadorCol) || undefined;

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
      reportadoPor,
      supervisorTienda:
        supervisorRaw || (noStore ? 'No aplica (sin tienda mencionada)' : 'Sin supervisor'),
      supervisorMatchStatus: noStore
        ? 'no-store'
        : supervisorRaw &&
            !supervisorRaw.toLowerCase().includes('no encontrado') &&
            !supervisorRaw.toLowerCase().includes('pendiente')
          ? 'matched'
          : 'not-found-in-sheet',
      ceco,
      ciudad,
      regional,
      segmento,
      formato,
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

  const supRange = `${env.supervisorsSheetName}!A:J`;
  const regRange = `${env.registroSheetName}!A:O`;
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

/**
 * Inserta una nueva fila en la pestaña `Registro` respetando sus 15 columnas (`A:O`):
 * `ID | FECHA | TRANSCRIPCIÓN | PUNTO OPERATIVO | QUIÉN REPORTA LA NOVEDAD | RESUMEN DE LA TRANSCRIPCIÓN |
 * PASOS SUGERIDOS (IA) | CENTRO DE COSTO | CIUDAD | REGIONAL | SEGMENTO | FORMATO | SUPERVISOR | GERENTE | CORREO TIENDA`.
 */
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
    report.tienda,
    report.reportadoPor || 'Sin usuario asignado',
    report.resumen,
    pasosJoined,
    report.ceco || '',
    report.ciudad || '',
    report.regional || '',
    report.segmento || '',
    report.formato || '',
    report.supervisorTienda,
    report.gerente || '',
    report.correo || '',
  ];

  // Determina la próxima fila libre usando únicamente la columna A (ID) para evitar que
  // `:append` desplace los datos a columnas derechas si existen celdas residuales en B..O.
  const colARows = await readSheetValues(env, `${env.registroSheetName}!A:A`);
  let lastFilledRow = 1; // La fila 1 se reserva siempre para encabezados (A1:O1).
  for (let i = 0; i < colARows.length; i++) {
    if (String(colARows[i]?.[0] ?? '').trim()) {
      lastFilledRow = i + 1;
    }
  }
  const targetRow = Math.max(2, lastFilledRow + 1);
  const targetRange = `${env.registroSheetName}!A${targetRow}:O${targetRow}`;
  const updateUrl =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.googleSheetsId)}` +
    `/values/${encodeURIComponent(targetRange)}?valueInputOption=USER_ENTERED`;

  let response = await fetch(updateUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [rowValues] }),
  });

  let payload = await response.json();

  // Si la hoja alcanzó su tope físico de filas, usa `:append` anclado en `!A:A` para expandirla.
  if (!response.ok && /exceeds grid limits/i.test(String(payload?.error?.message || ''))) {
    const appendRange = `${env.registroSheetName}!A:A`;
    const appendUrl =
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.googleSheetsId)}` +
      `/values/${encodeURIComponent(appendRange)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

    response = await fetch(appendUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [rowValues] }),
    });
    payload = await response.json();
  }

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
          .slice(0, 1000)
          .map((entry) => {
            const contextParts = [
              entry.ceco ? `CECO ${entry.ceco}` : '',
              entry.ciudad,
              entry.regional,
              entry.segmento,
              entry.formato,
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
CATÁLOGO OFICIAL DE PUNTOS OPERATIVOS JUAN VALDEZ (pestaña "${env.supervisorsSheetName}" de Google Sheets, con CECO, ciudad, regional, segmento y formato):
${storeCatalogLines}

REGLA CRÍTICA PARA IDENTIFICAR EL PUNTO OPERATIVO ("tienda"):
- Escucha atentamente si el hablante menciona una tienda, punto operativo, código CECO (centro de costo), centro comercial, aeropuerto o ciudad (por ejemplo: "Aeropuerto Cúcuta 2" o "4111326" -> "TJV AEROP CUCUTA 2"; "Diagonal Santander" -> "TJV DIAGONAL SANTAN"; "Cineco Molinos" -> "CINECO MOLINOS MEDELLIN").
- Si el punto operativo o código CECO mencionado coincide con alguno del catálogo oficial (aunque omitan prefijos como TJV/TVJ/Tienda/Juan Valdez o tengan variaciones ortográficas/abreviaturas), devuelve ÚNICAMENTE el nombre/código oficial exacto antes del paréntesis (ej. "TJV AEROP CUCUTA 2", sin incluir CECO ni ciudad entre paréntesis).
- Si mencionan un punto operativo que NO está en el catálogo, devuelve el nombre tal como se dijo en el audio.
- Si NO se menciona ningún punto operativo o tienda en el audio, devuelve EXACTAMENTE: "Sin tienda mencionada". Nunca inventes ni asumas una tienda.`
    : `
REGLA CRÍTICA PARA IDENTIFICAR EL PUNTO OPERATIVO ("tienda"):
- Extrae el nombre exacto de la tienda o punto operativo Juan Valdez mencionado en el audio.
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
