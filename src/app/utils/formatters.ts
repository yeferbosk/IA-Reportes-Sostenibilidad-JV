/**
 * @fileoverview Utilidades de formateo para fechas, identificadores, nombres de tienda
 * y métricas de audio en el dominio Sostenibilidad Procafecol.
 */
import { SustainabilityReport } from '../models/sustainability.models';

/** Valor canónico exigido cuando un audio no menciona ninguna tienda Juan Valdez®. */
const NO_STORE_SENTINEL = 'Sin tienda mencionada';

/** Rellena enteros positivos menores a 10 con un cero a la izquierda (2 dígitos). */
function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formatea una fecha estrictamente como AAAA/MM/DD:HH:MM:SS (hora local 24h).
 */
export function formatFechaProcafecol(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  return `${year}/${month}/${day}:${hours}:${minutes}:${seconds}`;
}

/**
 * Genera un ID legible y único para cada reporte de Sostenibilidad Procafecol.
 * Ejemplo: JV-SOST-20261210-001
 */
export function generateReportId(
  date: Date,
  existingReports: readonly SustainabilityReport[],
): string {
  const datePart = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
  const prefix = `JV-SOST-${datePart}-`;

  let maxSequence = 0;
  for (const report of existingReports) {
    if (!report.id.startsWith(prefix)) {
      continue;
    }
    const suffix = Number.parseInt(report.id.slice(prefix.length), 10);
    if (!Number.isNaN(suffix) && suffix > maxSequence) {
      maxSequence = suffix;
    }
  }

  return `${prefix}${String(maxSequence + 1).padStart(3, '0')}`;
}

/**
 * Normaliza el nombre de tienda extraído por Gemini asegurando el texto
 * estándar cuando no se mencionó ninguna tienda en el audio.
 */
export function normalizeMentionedStore(rawStore: string | null | undefined): string {
  const trimmed = (rawStore ?? '').trim();
  if (!trimmed) {
    return NO_STORE_SENTINEL;
  }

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

/** Indica si el nombre de tienda normalizado corresponde a una ausencia de mención. */
export function isNoStoreMentioned(storeName: string): boolean {
  return normalizeMentionedStore(storeName) === NO_STORE_SENTINEL;
}

/** Convierte un tamaño en bytes a una cadena legible (`B`, `KB`, `MB`). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

/** Formatea una duración en segundos al formato `MM:SS`. */
export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || Number.isNaN(seconds) || seconds < 0) {
    return '--:--';
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${pad2(mins)}:${pad2(secs)}`;
}
