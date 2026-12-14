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

/**
 * Busca la tienda mencionada dentro del directorio cargado desde la pestaña Supervisores
 * de Google Sheets (`TIENDA`, `SUPERVISOR`, `CIUDAD`, `CORREO`, `GERENTE`, `OPERADOR`).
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

  const rawQuery = normalizeStoreText(mentionedStore, false);
  const strippedQuery = normalizeStoreText(mentionedStore, true);

  let bestEntry: StoreSupervisorEntry | null = null;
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

    const scoreRaw = computeStoreSimilarity(rawQuery, rawCandidate);
    const scoreStripped = computeStoreSimilarity(strippedQuery, strippedCandidate);
    const score = Math.max(scoreRaw, scoreStripped);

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
 * Convierte filas de la pestaña Supervisores
 * (`TIENDA | SUPERVISOR | CIUDAD | CORREO | GERENTE | OPERADOR`) en entradas tipadas.
 */
export function mapRowsToStoreSupervisors(rows: string[][]): StoreSupervisorEntry[] {
  if (rows.length === 0) {
    return [];
  }

  let tiendaCol = 0;
  let supervisorCol = 1;
  let ciudadCol = 2;
  let correoCol = 3;
  let gerenteCol = 4;
  let operadorCol = 5;
  let startIndex = 0;

  const firstRow = rows[0].map(normalizeHeader);
  const findOptHeader = (candidates: string[]): number =>
    firstRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const detectedTiendaIdx = findOptHeader(['tienda', 'sede', 'punto', 'store']);
  const detectedSupervisorIdx = findOptHeader(['supervisor', 'responsable', 'lider']);
  const detectedCiudadIdx = findOptHeader(['ciudad', 'city', 'municipio']);
  const detectedCorreoIdx = findOptHeader(['correo', 'email', 'mail']);
  const detectedGerenteIdx = findOptHeader(['gerente', 'manager', 'jefe']);
  const detectedOperadorIdx = findOptHeader(['operador', 'operator', 'franquicia']);

  if (detectedTiendaIdx !== -1 || detectedSupervisorIdx !== -1) {
    tiendaCol = detectedTiendaIdx !== -1 ? detectedTiendaIdx : 0;
    supervisorCol = detectedSupervisorIdx !== -1 ? detectedSupervisorIdx : tiendaCol === 0 ? 1 : 0;
    ciudadCol = detectedCiudadIdx !== -1 ? detectedCiudadIdx : 2;
    correoCol = detectedCorreoIdx !== -1 ? detectedCorreoIdx : 3;
    gerenteCol = detectedGerenteIdx !== -1 ? detectedGerenteIdx : 4;
    operadorCol = detectedOperadorIdx !== -1 ? detectedOperadorIdx : 5;
    startIndex = 1;
  }

  const entries: StoreSupervisorEntry[] = [];
  const seen = new Set<string>();

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    const tienda = (row[tiendaCol] ?? '').trim();
    const supervisor = (row[supervisorCol] ?? '').trim();
    const ciudad = (row[ciudadCol] ?? '').trim();
    const correo = (row[correoCol] ?? '').trim();
    const gerente = (row[gerenteCol] ?? '').trim();
    const operador = (row[operadorCol] ?? '').trim();

    if (!tienda) {
      continue;
    }

    const dedupeKey = tienda.toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }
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

/**
 * Descompone la celda `SIGUIENTES PASOS` de Sheets (multilínea o separada por `|`)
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
 * Convierte filas de la pestaña Registro de Google Sheets:
 * ID | FECHA | TRANCRIPCION | RESUMEN DE LA TRANSCRIPCION | SIGUIENTES PASOS | TIENDA | SUPERVISOR TIENDA | CIUDAD | CORREO | GERENTE | OPERADOR
 */
export function mapRowsToRegistroReports(rows: string[][]): SustainabilityReport[] {
  if (rows.length === 0) {
    return [];
  }

  const headers = rows[0].map(normalizeHeader);
  const hasHeader =
    headers.some((h) => h === 'id' || h.includes('fecha') || h.includes('tran')) ||
    headers.some((h) => h.includes('tienda'));

  const findCol = (candidates: string[], fallback: number): number => {
    if (!hasHeader) return fallback;
    const idx = headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));
    return idx !== -1 ? idx : fallback;
  };

  const idCol = findCol(['id'], 0);
  const fechaCol = findCol(['fecha'], 1);
  const transCol = findCol(['tran'], 2); // Acepta TRANCRIPCION y TRANSCRIPCION
  const resumenCol = findCol(['resumen'], 3);
  const pasosCol = findCol(['siguientes', 'pasos'], 4);
  const tiendaCol = findCol(['tienda'], 5);
  const supCol = findCol(['supervisor'], 6);
  const ciudadCol = findCol(['ciudad', 'city'], 7);
  const correoCol = findCol(['correo', 'email', 'mail'], 8);
  const gerenteCol = findCol(['gerente', 'manager'], 9);
  const operadorCol = findCol(['operador', 'operator'], 10);

  const startIndex = hasHeader ? 1 : 0;
  const reports: SustainabilityReport[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    const id = (row[idCol] ?? '').trim();
    const fecha = (row[fechaCol] ?? '').trim();
    const transcripcion = (row[transCol] ?? '').trim();
    const resumen = (row[resumenCol] ?? '').trim();
    const pasosRaw = (row[pasosCol] ?? '').trim();
    const tiendaRaw = (row[tiendaCol] ?? '').trim();
    const supervisorRaw = (row[supCol] ?? '').trim();
    const ciudad = (row[ciudadCol] ?? '').trim() || undefined;
    const correo = (row[correoCol] ?? '').trim() || undefined;
    const gerente = (row[gerenteCol] ?? '').trim() || undefined;
    const operador = (row[operadorCol] ?? '').trim() || undefined;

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
