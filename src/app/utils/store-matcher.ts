/**
 * @fileoverview Motor de normalización, emparejamiento difuso de tiendas y mapeo
 * tabular entre Google Sheets / CSV y los modelos de dominio de Sostenibilidad.
 */
import {
  StoreSupervisorEntry,
  SupervisorLookupResult,
  SustainabilityReport,
} from '../models/sustainability.models';
import { isNoStoreMentioned, normalizeMentionedStore } from './formatters';

/**
 * Palabras operativas y prefijos frecuentes en puntos Juan Valdez® que aportan
 * ruido al comparar nombres hablados en voz frente a códigos del directorio.
 */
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

/** Normaliza encabezados de columnas (sin tildes, minúsculas y espacios simples). */
function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normaliza texto eliminando tildes, puntuación y prefijos operativos (TJV, TVJ, JV, Tienda, CC)
 * para lograr emparejamientos robustos entre lo que menciona el audio y la hoja Supervisores.
 */
export function normalizeStoreText(value: string, stripNoise = true): string {
  const base = value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/c\.?\s*c\.?/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripNoise) {
    return base;
  }

  const filteredTokens = base
    .split(' ')
    .filter((token) => token.length > 0 && !STORE_NOISE_WORDS.has(token));

  return filteredTokens.length > 0 ? filteredTokens.join(' ') : base;
}

/**
 * Calcula la distancia de edición (Levenshtein) entre dos cadenas normalizadas
 * usando programación dinámica con complejidad espacial O(n).
 */
function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = Array.from({ length: n + 1 }, (_, i) => i);
  const curr = new Array<number>(n + 1);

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

/**
 * Calcula una puntuación de similitud en el rango [0, 1] combinando igualdad exacta,
 * contención de subcadenas, solapamiento de tokens y similitud por Levenshtein.
 */
function computeStoreSimilarity(queryNorm: string, candidateNorm: string): number {
  if (!queryNorm || !candidateNorm) {
    return 0;
  }
  if (queryNorm === candidateNorm) {
    return 1;
  }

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
    if (candidateTokens.has(token)) {
      intersection++;
    }
  }
  const union = new Set([...queryTokens, ...candidateTokens]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  const maxLen = Math.max(queryNorm.length, candidateNorm.length);
  const editRatio = maxLen > 0 ? 1 - levenshteinDistance(queryNorm, candidateNorm) / maxLen : 0;

  return Math.max(jaccard * 0.92, editRatio);
}

/** Construye una respuesta de coincidencia exitosa incluyendo todos los metadatos de la tienda. */
function buildMatchedLookup(entry: StoreSupervisorEntry, matchConfidence: number): SupervisorLookupResult {
  return {
    supervisorTienda: entry.supervisor,
    status: 'matched',
    matchedSheetStoreName: entry.tienda,
    matchConfidence,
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

/**
 * Busca la tienda mencionada dentro del directorio cargado desde la pestaña Supervisores
 * de Google Sheets (por coincidencia exacta de CECO, nombre oficial o algoritmo difuso).
 */
export function lookupSupervisorInDirectory(
  mentionedStore: string,
  directory: readonly StoreSupervisorEntry[],
  isSheetsConfigured: boolean,
): SupervisorLookupResult {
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

  const cecoMatch = mentionedStore.match(/\b(\d{5,10})\b/);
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

  let bestEntry: StoreSupervisorEntry | null = null;
  let bestScore = 0;

  for (const entry of directory) {
    const rawCandidate = normalizeStoreText(entry.tienda, false);
    const strippedCandidate = entry.normalizedTienda || normalizeStoreText(entry.tienda, true);

    if (rawQuery === rawCandidate || (strippedQuery && strippedQuery === strippedCandidate)) {
      return buildMatchedLookup(entry, 1);
    }

    const scoreRaw = computeStoreSimilarity(rawQuery, rawCandidate);
    const scoreStripped = computeStoreSimilarity(strippedQuery, strippedCandidate);
    const score = Math.max(scoreRaw, scoreStripped);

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
 * Extrae el ID de un enlace completo de Google Sheets o devuelve el ID si ya viene limpio.
 */
export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match?.[1]) {
    return match[1];
  }
  return trimmed;
}

/**
 * Convierte filas de la pestaña `Supervisores` (`A:J`):
 * `CECO | TIENDA | CIUDAD | Regional | SEGMENTO | FORMATO ICG | SUPERVISOR | GERENTE | CORREO | OPERADOR`.
 */
export function mapRowsToStoreSupervisors(rows: string[][]): StoreSupervisorEntry[] {
  if (rows.length === 0) {
    return [];
  }

  const firstRow = rows[0].map(normalizeHeader);
  const findOptHeader = (candidates: string[]): number =>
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

  const readCell = (row: string[], idx: number): string =>
    idx >= 0 ? (row[idx] ?? '').trim() : '';

  const entries: StoreSupervisorEntry[] = [];
  const seen = new Set<string>();

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    const tienda = readCell(row, tiendaCol);
    if (!tienda) {
      continue;
    }

    const dedupeKey = tienda.toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }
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

/**
 * Descompone la celda `PASOS SUGERIDOS (IA)` de Sheets (multilínea o separada por `|`)
 * en una lista limpia de acciones sin numeración inicial redundante.
 */
function splitSiguientesPasosText(raw: string): string[] {
  const clean = raw.trim();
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
 * Convierte filas de la pestaña `Registro` (`A:O`) de Google Sheets en objetos `SustainabilityReport`:
 * `ID | FECHA | TRANSCRIPCIÓN | PUNTO OPERATIVO | QUIÉN REPORTA LA NOVEDAD | RESUMEN DE LA TRANSCRIPCIÓN |
 * PASOS SUGERIDOS (IA) | CENTRO DE COSTO | CIUDAD | REGIONAL | SEGMENTO | FORMATO | SUPERVISOR | GERENTE | CORREO TIENDA`.
 */
export function mapRowsToRegistroReports(rows: string[][]): SustainabilityReport[] {
  if (rows.length === 0) {
    return [];
  }

  const headers = rows[0].map(normalizeHeader);
  const hasHeader =
    headers.some((h) => h === 'id' || h.includes('fecha') || h.includes('tran')) ||
    headers.some((h) => h.includes('punto operativo') || h.includes('tienda'));

  const findCol = (predicate: (header: string) => boolean, fallback: number): number => {
    if (!hasHeader) return fallback;
    const idx = headers.findIndex(predicate);
    return idx !== -1 ? idx : -1;
  };
  const matchAny = (candidates: string[]) => (h: string) =>
    candidates.some((c) => h === c || h.includes(c));

  const idCol = findCol((h) => h === 'id', 0);
  const fechaCol = findCol(matchAny(['fecha']), 1);
  const transCol = findCol(
    (h) => (h.startsWith('tran') || h === 'transcripcion' || h === 'trancripcion') && !h.includes('resumen'),
    2,
  );
  const tiendaCol = findCol(matchAny(['punto operativo', 'tienda']), 3);
  const reportadoCol = findCol(
    matchAny(['quien reporta', 'reportado por', 'usuario', 'reporta']),
    4,
  );
  const resumenCol = findCol(matchAny(['resumen']), 5);
  const pasosCol = findCol(
    matchAny(['pasos sugeridos', 'siguientes pasos', 'pasos', 'siguientes']),
    6,
  );
  const cecoCol = findCol(matchAny(['centro de costo', 'ceco']), 7);
  const ciudadCol = findCol(matchAny(['ciudad', 'city']), 8);
  const regionalCol = findCol(matchAny(['regional', 'region']), 9);
  const segmentoCol = findCol(matchAny(['segmento', 'segment']), 10);
  const formatoCol = findCol(matchAny(['formato', 'formato icg']), 11);
  const supCol = findCol(matchAny(['supervisor tienda', 'supervisor']), 12);
  const gerenteCol = findCol(matchAny(['gerente', 'manager']), 13);
  const correoCol = findCol(matchAny(['correo tienda', 'correo', 'email', 'mail']), 14);
  const operadorCol = hasHeader ? findCol(matchAny(['operador', 'operator']), -1) : -1;

  const readCell = (row: string[], idx: number): string =>
    idx >= 0 ? (row[idx] ?? '').trim() : '';

  const startIndex = hasHeader ? 1 : 0;
  const reports: SustainabilityReport[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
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

    if (!id && !fecha && !transcripcion && !resumen) {
      continue;
    }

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

/**
 * Parsea texto CSV (RFC 4180, soportando comas o punto y coma) a matriz de cadenas.
 */
export function parseCsvMatrix(csvText: string): string[][] {
  const cleanText = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleanText) {
    return [];
  }

  const firstLine = cleanText.split(/\r?\n/, 1)[0] ?? '';
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  return rows;
}
