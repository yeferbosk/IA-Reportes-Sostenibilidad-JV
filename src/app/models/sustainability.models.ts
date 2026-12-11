export type SheetsConnectionMode = 'api-v4' | 'public-csv';

export type SupervisorMatchStatus =
  | 'matched'
  | 'no-store'
  | 'not-found-in-sheet'
  | 'sheet-not-configured';

export type SheetsSyncStatus = 'synced' | 'pending' | 'error';

export type SustainabilityPriority = 'Alta' | 'Media' | 'Baja';

export interface AppConfig {
  geminiApiKey: string;
  geminiModel: string;
  sheetsMode: SheetsConnectionMode;
  googleSheetsId: string;
  googleSheetsApiKey: string;
  googleOAuthClientId: string;
  googleOAuthToken: string;
  supervisorsSheetName: string;
  registroSheetName: string;
}

export interface StoreSupervisorEntry {
  tienda: string;
  supervisor: string;
  normalizedTienda: string;
}

export interface SupervisorLookupResult {
  supervisorTienda: string;
  status: SupervisorMatchStatus;
  matchedSheetStoreName?: string;
  matchConfidence?: number;
}

export interface AudioInputData {
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds?: number;
  source: 'upload' | 'recording';
  objectUrl: string;
}

export interface GeminiAudioAnalysisPayload {
  transcripcion: string;
  resumen: string;
  siguientesPasos: string[];
  tienda: string;
  categoriaSostenibilidad: string;
  prioridad: SustainabilityPriority;
}

export interface SustainabilityReport {
  id: string;
  fecha: string;
  transcripcion: string;
  resumen: string;
  siguientesPasos: string[];
  tienda: string;
  supervisorTienda: string;
  supervisorMatchStatus: SupervisorMatchStatus;
  matchedSheetStoreName?: string;
  categoriaSostenibilidad: string;
  prioridad: SustainabilityPriority;
  audioFileName: string;
  audioDurationSeconds?: number;
  modelUsed: string;
  sheetsSyncStatus: SheetsSyncStatus;
  sheetsSyncError?: string;
  isDemo?: boolean;
}
