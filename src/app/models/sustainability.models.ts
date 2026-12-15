/**
 * Resultado del cruce entre la tienda mencionada en el audio y la pestaña `Supervisores`.
 * - `matched`: coincidencia encontrada en Google Sheets.
 * - `no-store`: no se mencionó ninguna tienda en el audio.
 * - `not-found-in-sheet`: se mencionó una tienda que no figura en `Supervisores`.
 * - `sheet-not-configured`: no hay directorio ni credenciales de Google Sheets disponibles.
 */
export type SupervisorMatchStatus =
  | 'matched'
  | 'no-store'
  | 'not-found-in-sheet'
  | 'sheet-not-configured';

/** Estado de persistencia del reporte dentro de la pestaña `Registro` en Google Sheets. */
export type SheetsSyncStatus = 'synced' | 'pending' | 'error';

/** Nivel de prioridad sugerido por Gemini para la atención del reporte en Sostenibilidad. */
export type SustainabilityPriority = 'Alta' | 'Media' | 'Baja';

/** Fila normalizada proveniente de la pestaña `Usuarios` (`NOMBRE`, `CARGO`). */
export interface ReportUser {
  nombre: string;
  cargo: string;
}

/**
 * Fila normalizada proveniente de la pestaña `Supervisores`
 * (`CECO`, `TIENDA`, `CIUDAD`, `Regional`, `SEGMENTO`, `FORMATO ICG`, `SUPERVISOR`, `GERENTE`, `CORREO`, `OPERADOR`).
 */
export interface StoreSupervisorEntry {
  ceco: string;
  tienda: string;
  ciudad: string;
  regional: string;
  segmento: string;
  formato: string;
  supervisor: string;
  gerente: string;
  correo: string;
  operador: string;
  /** Nombre preprocesado sin prefijos (`TJV`/`TVJ`) ni tildes para emparejamiento difuso. */
  normalizedTienda: string;
}

/** Resultado del algoritmo de búsqueda de supervisor y metadatos del punto operativo. */
export interface SupervisorLookupResult {
  supervisorTienda: string;
  status: SupervisorMatchStatus;
  matchedSheetStoreName?: string;
  matchConfidence?: number;
  ceco?: string;
  ciudad?: string;
  regional?: string;
  segmento?: string;
  formato?: string;
  correo?: string;
  gerente?: string;
  operador?: string;
}

/** Archivo de audio cargado o grabado en vivo desde el navegador listo para analizarse. */
export interface AudioInputData {
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds?: number;
  source: 'upload' | 'recording';
  /** URL temporal creada con `URL.createObjectURL`; debe liberarse al reemplazar o destruir. */
  objectUrl: string;
}

/** Estructura JSON estricta exigida al modelo Gemini mediante `responseSchema`. */
export interface GeminiAudioAnalysisPayload {
  transcripcion: string;
  resumen: string;
  siguientesPasos: string[];
  tienda: string;
  categoriaSostenibilidad: string;
  prioridad: SustainabilityPriority;
}

/** Ficha completa de un reporte de Sostenibilidad Procafecol almacenada en `Registro` (`A:O`) y caché local. */
export interface SustainabilityReport {
  /** Identificador único secuencial por día, ej. `JV-SOST-20261210-001`. */
  id: string;
  /** Marca de tiempo local estricta en formato `AAAA/MM/DD:HH:MM:SS`. */
  fecha: string;
  transcripcion: string;
  resumen: string;
  siguientesPasos: string[];
  /** Punto operativo (`PUNTO OPERATIVO` en `Registro`) o `Sin tienda mencionada`. */
  tienda: string;
  /** Nombre completo de quien reporta la novedad según la pestaña `Usuarios`. */
  reportadoPor?: string;
  /** Cargo asociado en `Usuarios` de quien reportó la novedad. */
  reportadoPorCargo?: string;
  supervisorTienda: string;
  supervisorMatchStatus: SupervisorMatchStatus;
  matchedSheetStoreName?: string;
  /** Centro de costo (`CENTRO DE COSTO` en `Registro` / `CECO` en `Supervisores`). */
  ceco?: string;
  ciudad?: string;
  regional?: string;
  segmento?: string;
  formato?: string;
  correo?: string;
  gerente?: string;
  operador?: string;
  categoriaSostenibilidad: string;
  prioridad: SustainabilityPriority;
  audioFileName: string;
  audioDurationSeconds?: number;
  modelUsed: string;
  sheetsSyncStatus: SheetsSyncStatus;
  sheetsSyncError?: string;
  isDemo?: boolean;
}
