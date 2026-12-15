import { Injectable, computed, inject, signal } from '@angular/core';
import {
  GeminiAudioAnalysisPayload,
  SustainabilityReport,
} from '../models/sustainability.models';
import {
  formatFechaProcafecol,
  generateReportId,
  isNoStoreMentioned,
} from '../utils/formatters';
import { SheetsService } from './sheets.service';
import { UserSessionService } from './user-session.service';

/** Clave de persistencia local para el historial y cola offline de reportes. */
const REPORTS_STORAGE_KEY = 'jv_sost_reports_v7';

/**
 * Gestiona el historial reactivo de reportes (`Registro`), su sincronización bidireccional
 * con Google Sheets, la cola de reintentos offline y la exportación a CSV/JSON.
 */
@Injectable({ providedIn: 'root' })
export class ReportHistoryService {
  private readonly sheetsService = inject(SheetsService);
  private readonly userSession = inject(UserSessionService);

  private readonly _reports = signal<SustainabilityReport[]>(this.loadReports());
  private readonly _selectedReportId = signal<string | null>(
    this._reports()[0]?.id ?? null,
  );
  private readonly _syncingRegistro = signal(false);
  private readonly _registroError = signal<string | null>(null);

  /** Lista completa de reportes (locales, sincronizados y demos) ordenados por llegada. */
  readonly reports = this._reports.asReadonly();
  /** Identificador del reporte actualmente expandido/seleccionado en la UI. */
  readonly selectedReportId = this._selectedReportId.asReadonly();
  /** Indica si está en progreso la lectura de la pestaña `Registro` desde Sheets. */
  readonly syncingRegistro = this._syncingRegistro.asReadonly();
  /** Error de la última sincronización de `Registro`, o `null`. */
  readonly registroError = this._registroError.asReadonly();

  /** Total de reportes reales que aún no se han confirmado en Google Sheets. */
  readonly pendingSyncCount = computed(
    () => this._reports().filter((r) => r.sheetsSyncStatus !== 'synced' && !r.isDemo).length,
  );

  /** Devuelve el reporte actualmente seleccionado o el más reciente del historial. */
  selectedReport(): SustainabilityReport | null {
    const id = this._selectedReportId();
    if (!id) return this._reports()[0] ?? null;
    return this._reports().find((r) => r.id === id) ?? this._reports()[0] ?? null;
  }

  /** Establece qué reporte debe mostrarse como activo en el detalle o historial. */
  selectReport(id: string): void {
    this._selectedReportId.set(id);
  }

  /**
   * Inserta o actualiza un reporte ya analizado al inicio del historial,
   * lo marca como seleccionado y persiste la caché en `localStorage`.
   */
  recordAnalyzedReport(report: SustainabilityReport): SustainabilityReport {
    const next = [report, ...this._reports().filter((r) => r.id !== report.id)];
    this._reports.set(next);
    this._selectedReportId.set(report.id);
    this.persistReports(next);
    return report;
  }

  /** Crea una ficha local (usada en pruebas y demos) e intenta persistirla en `Registro`. */
  async createAndPersistReport(params: {
    analysis: GeminiAudioAnalysisPayload;
    audioFileName: string;
    audioDurationSeconds?: number;
    modelUsed: string;
    reportedBy?: string;
    reportedByRole?: string;
    isDemo?: boolean;
  }): Promise<SustainabilityReport> {
    const now = new Date();
    const id = generateReportId(now, this._reports());
    const fecha = formatFechaProcafecol(now);
    const lookup = this.sheetsService.lookupSupervisor(params.analysis.tienda);
    const activeUser = this.userSession.selectedUser();

    const resolvedStore =
      lookup.status === 'matched' && lookup.matchedSheetStoreName
        ? lookup.matchedSheetStoreName
        : params.analysis.tienda;

    const report: SustainabilityReport = {
      id,
      fecha,
      transcripcion: params.analysis.transcripcion,
      resumen: params.analysis.resumen,
      siguientesPasos: params.analysis.siguientesPasos,
      tienda: resolvedStore,
      reportadoPor: params.reportedBy ?? activeUser?.nombre ?? 'Sin usuario asignado',
      reportadoPorCargo: params.reportedByRole ?? activeUser?.cargo,
      supervisorTienda: lookup.supervisorTienda,
      supervisorMatchStatus: lookup.status,
      matchedSheetStoreName: lookup.matchedSheetStoreName,
      ceco: lookup.ceco,
      ciudad: lookup.ciudad,
      regional: lookup.regional,
      segmento: lookup.segmento,
      formato: lookup.formato,
      correo: lookup.correo,
      gerente: lookup.gerente,
      operador: lookup.operador,
      categoriaSostenibilidad: params.analysis.categoriaSostenibilidad,
      prioridad: params.analysis.prioridad,
      audioFileName: params.audioFileName,
      audioDurationSeconds: params.audioDurationSeconds,
      modelUsed: params.modelUsed,
      sheetsSyncStatus: 'pending',
      isDemo: params.isDemo,
    };

    this.recordAnalyzedReport(report);

    if (!params.isDemo) {
      return this.persistToGoogleSheets(report.id);
    }
    return report;
  }

  /**
   * Envía un reporte local a la función `/api/registro` para agregar su fila
   * en Google Sheets y actualiza su `sheetsSyncStatus` (`synced` o `error`).
   */
  async persistToGoogleSheets(reportId: string): Promise<SustainabilityReport> {
    const target = this._reports().find((r) => r.id === reportId);
    if (!target) {
      throw new Error('No se encontró el reporte para guardar en Google Sheets.');
    }

    try {
      await this.sheetsService.appendRegistroReport(target);
      const updatedReport: SustainabilityReport = {
        ...target,
        sheetsSyncStatus: 'synced',
        sheetsSyncError: undefined,
      };
      this.replaceReport(updatedReport);
      return updatedReport;
    } catch (err) {
      const errorMsg =
        err instanceof Error
          ? err.message
          : 'No se pudo guardar en la hoja Registro de Google Sheets.';
      const updatedReport: SustainabilityReport = {
        ...target,
        sheetsSyncStatus: 'error',
        sheetsSyncError: errorMsg,
      };
      this.replaceReport(updatedReport);
      return updatedReport;
    }
  }

  /**
   * Descarga todas las filas de la pestaña `Registro` en Google Sheets y las fusiona
   * preservando cualquier reporte local pendiente o demo aún no subido.
   */
  async syncRegistroFromSheets(): Promise<number> {
    this._syncingRegistro.set(true);
    this._registroError.set(null);

    try {
      const remoteReports = await this.sheetsService.fetchRegistroReports();
      const localPending = this._reports().filter(
        (r) => r.sheetsSyncStatus !== 'synced' || r.isDemo,
      );

      const mergedMap = new Map<string, SustainabilityReport>();
      for (const local of localPending) {
        mergedMap.set(local.id, local);
      }
      for (const remote of remoteReports) {
        const existingLocal = mergedMap.get(remote.id);
        if (existingLocal) {
          if (!existingLocal.isDemo) {
            mergedMap.set(remote.id, {
              ...remote,
              ...existingLocal,
              sheetsSyncStatus: 'synced',
              sheetsSyncError: undefined,
            });
          }
          continue;
        }

        // Enriquece filas históricas o incompletas de Registro usando Supervisores y Usuarios.
        const needsStoreEnrich =
          !remote.ceco ||
          !remote.ciudad ||
          !remote.regional ||
          !remote.segmento ||
          !remote.formato ||
          !remote.correo ||
          !remote.gerente ||
          !remote.operador;
        const lookup = needsStoreEnrich
          ? this.sheetsService.lookupSupervisor(remote.tienda)
          : null;
        mergedMap.set(remote.id, {
          ...remote,
          reportadoPorCargo:
            remote.reportadoPorCargo || this.userSession.findCargoByName(remote.reportadoPor),
          ceco: remote.ceco || lookup?.ceco,
          ciudad: remote.ciudad || lookup?.ciudad,
          regional: remote.regional || lookup?.regional,
          segmento: remote.segmento || lookup?.segmento,
          formato: remote.formato || lookup?.formato,
          correo: remote.correo || lookup?.correo,
          gerente: remote.gerente || lookup?.gerente,
          operador: remote.operador || lookup?.operador,
        });
      }

      const merged = Array.from(mergedMap.values());
      this._reports.set(merged);
      if (!this._selectedReportId() && merged.length > 0) {
        this._selectedReportId.set(merged[0].id);
      }
      this.persistReports(merged);
      return remoteReports.length;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Error leyendo la pestaña Registro.';
      this._registroError.set(msg);
      throw new Error(msg);
    } finally {
      this._syncingRegistro.set(false);
    }
  }

  /** Reintenta secuencialmente el envío a Google Sheets de los reportes con estado pendiente/error. */
  async retryPendingSyncs(): Promise<{ synced: number; failed: number }> {
    const pending = this._reports().filter(
      (r) => r.sheetsSyncStatus !== 'synced' && !r.isDemo,
    );
    let synced = 0;
    let failed = 0;

    for (const item of pending) {
      const res = await this.persistToGoogleSheets(item.id);
      if (res.sheetsSyncStatus === 'synced') {
        synced++;
      } else {
        failed++;
      }
    }
    return { synced, failed };
  }

  /** Reevalúa el emparejamiento tienda -> supervisor y metadatos de tienda de todo el historial. */
  recalculateSupervisors(): void {
    const updated = this._reports().map((report) => {
      const lookup = this.sheetsService.lookupSupervisor(report.tienda);
      return {
        ...report,
        tienda:
          lookup.status === 'matched' && lookup.matchedSheetStoreName
            ? lookup.matchedSheetStoreName
            : report.tienda,
        reportadoPorCargo:
          report.reportadoPorCargo || this.userSession.findCargoByName(report.reportadoPor),
        supervisorTienda: lookup.supervisorTienda,
        supervisorMatchStatus: lookup.status,
        matchedSheetStoreName: lookup.matchedSheetStoreName,
        ceco: lookup.ceco || report.ceco,
        ciudad: lookup.ciudad || report.ciudad,
        regional: lookup.regional || report.regional,
        segmento: lookup.segmento || report.segmento,
        formato: lookup.formato || report.formato,
        correo: lookup.correo || report.correo,
        gerente: lookup.gerente || report.gerente,
        operador: lookup.operador || report.operador,
      };
    });
    this._reports.set(updated);
    this.persistReports(updated);
  }

  /**
   * Genera un reporte de demostración realista (con tienda o sin tienda mencionada)
   * para validar el tablero sin consumir cuota de Gemini ni ensuciar Google Sheets.
   */
  createDemoReport(withStoreMentioned: boolean): Promise<SustainabilityReport> {
    const firstStore = this.sheetsService.entries()[0]?.tienda;
    const demoStore = withStoreMentioned
      ? firstStore || 'TJV MARRIOT'
      : 'Sin tienda mencionada';

    const analysis: GeminiAudioAnalysisPayload = withStoreMentioned
      ? {
          transcripcion: `Hola equipo de Sostenibilidad Procafecol, reporto desde la tienda ${demoStore}. Hoy entregamos 16 kilos de borra de café para compostaje, pero necesitamos reponer las bolsas verdes de residuos orgánicos y revisar el punto de reciclaje en barra.`,
          resumen: `La tienda ${demoStore} entregó 16 kg de borra de café para aprovechamiento orgánico y solicita reposición de bolsas verdes junto con revisión del punto ecológico de barra.`,
          siguientesPasos: [
            `Despachar insumos de bolsas verdes para separación orgánica hacia ${demoStore}.`,
            'Validar señalética del punto ecológico de barra con el administrador de tienda.',
            'Registrar el pesaje semanal de 16 kg de borra de café en el seguimiento mensual.',
          ],
          tienda: demoStore,
          categoriaSostenibilidad: 'Gestión de Residuos y Borra de Café',
          prioridad: 'Media',
        }
      : {
          transcripcion:
            'Hola equipo de Sostenibilidad, queremos confirmar la campaña del mes para incentivar el uso de vasos reutilizables y conocer los indicadores de ahorro de energía.',
          resumen:
            'Consulta general sobre la campaña mensual de vasos reutilizables e indicadores de ahorro energético sin mencionar una tienda específica.',
          siguientesPasos: [
            'Compartir pieza de comunicación de la campaña de vasos reutilizables.',
            'Enviar resumen regional de indicadores energéticos.',
            'Solicitar confirmación de tienda si requiere acompañamiento en sitio.',
          ],
          tienda: 'Sin tienda mencionada',
          categoriaSostenibilidad: 'Empaques y Eficiencia Energética',
          prioridad: 'Baja',
        };

    return this.createAndPersistReport({
      analysis,
      audioFileName: withStoreMentioned
        ? 'audio_demo_tienda.mp3'
        : 'audio_demo_sin_tienda.mp3',
      audioDurationSeconds: 22,
      modelUsed: 'Simulación Local (Demo)',
      isDemo: true,
    });
  }

  /** Elimina un reporte de la lista local y reajusta el reporte seleccionado si aplica. */
  deleteReport(id: string): void {
    const next = this._reports().filter((r) => r.id !== id);
    this._reports.set(next);
    if (this._selectedReportId() === id) {
      this._selectedReportId.set(next[0]?.id ?? null);
    }
    this.persistReports(next);
  }

  /** Vacía por completo el historial cacheado en el navegador (`localStorage`). */
  clearLocalCache(): void {
    this._reports.set([]);
    this._selectedReportId.set(null);
    try {
      localStorage.removeItem(REPORTS_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  /** Descarga el historial completo como CSV compatible con Excel (UTF-8 con BOM, 15 columnas `A:O`). */
  exportAsCsv(): void {
    const headers = [
      'ID',
      'FECHA',
      'TRANSCRIPCIÓN',
      'PUNTO OPERATIVO',
      'QUIÉN REPORTA LA NOVEDAD',
      'RESUMEN DE LA TRANSCRIPCIÓN',
      'PASOS SUGERIDOS (IA)',
      'CENTRO DE COSTO',
      'CIUDAD',
      'REGIONAL',
      'SEGMENTO',
      'FORMATO',
      'SUPERVISOR',
      'GERENTE',
      'CORREO TIENDA',
    ];

    const escapeCsv = (value: string): string => `"${value.replace(/"/g, '""')}"`;

    const lines = [headers.map(escapeCsv).join(',')];
    for (const r of this._reports()) {
      lines.push(
        [
          r.id,
          r.fecha,
          r.transcripcion,
          r.tienda,
          r.reportadoPor || '',
          r.resumen,
          r.siguientesPasos.map((s, idx) => `${idx + 1}. ${s}`).join('\n'),
          r.ceco || '',
          r.ciudad || '',
          r.regional || '',
          r.segmento || '',
          r.formato || '',
          r.supervisorTienda,
          r.gerente || '',
          r.correo || '',
        ]
          .map(escapeCsv)
          .join(','),
      );
    }

    this.downloadBlob(
      new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }),
      `procafecol_registro_sostenibilidad_${Date.now()}.csv`,
    );
  }

  /** Descarga el historial completo de reportes en formato JSON estructurado legible. */
  exportAsJson(): void {
    const json = JSON.stringify(this._reports(), null, 2);
    this.downloadBlob(
      new Blob([json], { type: 'application/json;charset=utf-8;' }),
      `procafecol_registro_sostenibilidad_${Date.now()}.json`,
    );
  }

  /** Cuenta cuántos reportes tienen una tienda identificada (excluye `Sin tienda mencionada`). */
  countWithStore(): number {
    return this._reports().filter((r) => !isNoStoreMentioned(r.tienda)).length;
  }

  /** Reemplaza un reporte existente por ID preservando su orden y guardando en caché. */
  private replaceReport(updated: SustainabilityReport): void {
    const next = this._reports().map((r) => (r.id === updated.id ? updated : r));
    this._reports.set(next);
    this.persistReports(next);
  }

  /** Crea un enlace temporal de descarga en navegador y libera el ObjectURL tras disparar el clic. */
  private downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Carga los reportes persistidos en `localStorage` manejando errores de JSON corrupto. */
  private loadReports(): SustainabilityReport[] {
    try {
      const raw = localStorage.getItem(REPORTS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as SustainabilityReport[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /** Guarda de forma segura el arreglo completo de reportes en `localStorage`. */
  private persistReports(reports: SustainabilityReport[]): void {
    try {
      localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(reports));
    } catch {
      // Ignore storage quota errors.
    }
  }
}
