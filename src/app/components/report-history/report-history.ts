import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SustainabilityReport } from '../../models/sustainability.models';
import { ReportHistoryService } from '../../services/report-history.service';
import { isNoStoreMentioned } from '../../utils/formatters';

/**
 * Panel de trazabilidad sincronizado con la pestaña `Registro` de Google Sheets.
 * Permite buscar, filtrar por tienda/estado pendiente, abrir cada reporte en una ventana
 * emergente sin abandonar la pestaña, reintentar sincronizaciones y exportar CSV.
 */
@Component({
  selector: 'app-report-history',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './report-history.html',
  styleUrl: './report-history.scss',
})
export class ReportHistoryComponent {
  protected readonly reportHistory = inject(ReportHistoryService);

  /** Texto libre para filtrar por ID, tienda, ciudad, supervisor, operador, resumen o transcripción. */
  protected readonly searchQuery = signal('');
  /** Filtro rápido por presencia de tienda o pendientes de envío a Google Sheets. */
  protected readonly storeFilter = signal<'all' | 'with-store' | 'without-store' | 'pending'>(
    'all',
  );
  /** Banner temporal con el resultado de sincronización o reintento masivo. */
  protected readonly syncFeedback = signal<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  /** Deshabilita el botón de reintento mientras se procesan envíos pendientes. */
  protected readonly retryingPending = signal(false);
  /** Identificador del reporte abierto actualmente en la ventana emergente de detalle. */
  protected readonly modalReportId = signal<string | null>(null);
  /** Clave temporal (`json` o `transcription`) tras copiar desde la ventana emergente. */
  protected readonly copiedField = signal<string | null>(null);
  /** Bloquea doble clic al reintentar guardar en Sheets desde el modal. */
  protected readonly persistingReport = signal(false);

  /** Reporte reactivo mostrado en la ventana emergente, sincronizado en vivo con el servicio. */
  protected readonly modalReport = computed<SustainabilityReport | null>(() => {
    const id = this.modalReportId();
    if (!id) return null;
    return this.reportHistory.reports().find((r) => r.id === id) ?? null;
  });

  /** Lista filtrada reactivamente según el criterio de búsqueda y la píldora activa. */
  protected readonly filteredReports = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const filterMode = this.storeFilter();

    return this.reportHistory.reports().filter((r) => {
      if (filterMode === 'with-store' && isNoStoreMentioned(r.tienda)) {
        return false;
      }
      if (filterMode === 'without-store' && !isNoStoreMentioned(r.tienda)) {
        return false;
      }
      if (filterMode === 'pending' && (r.sheetsSyncStatus === 'synced' || r.isDemo)) {
        return false;
      }
      if (!q) return true;

      return (
        r.id.toLowerCase().includes(q) ||
        r.tienda.toLowerCase().includes(q) ||
        r.supervisorTienda.toLowerCase().includes(q) ||
        (r.ciudad ?? '').toLowerCase().includes(q) ||
        (r.correo ?? '').toLowerCase().includes(q) ||
        (r.gerente ?? '').toLowerCase().includes(q) ||
        (r.operador ?? '').toLowerCase().includes(q) ||
        r.resumen.toLowerCase().includes(q) ||
        r.transcripcion.toLowerCase().includes(q)
      );
    });
  });

  /** Cierra la ventana emergente al presionar la tecla Escape. */
  @HostListener('document:keydown.escape')
  protected onEscapeKey(): void {
    if (this.modalReportId()) {
      this.closeModal();
    }
  }

  /** Selecciona el reporte y abre su ficha completa en una ventana emergente sobre la misma vista. */
  protected openReport(id: string): void {
    this.reportHistory.selectReport(id);
    this.copiedField.set(null);
    this.modalReportId.set(id);
  }

  /** Cierra la ventana emergente de detalle del reporte. */
  protected closeModal(): void {
    this.modalReportId.set(null);
    this.copiedField.set(null);
  }

  /** Elimina un reporte de la caché local sin propagar el clic hacia `openReport`. */
  protected deleteReport(id: string, event: Event): void {
    event.stopPropagation();
    if (this.modalReportId() === id) {
      this.closeModal();
    }
    this.reportHistory.deleteReport(id);
  }

  /** Reintenta guardar en `Registro` el reporte abierto en la ventana emergente. */
  protected async retryPersistModalReport(reportId: string): Promise<void> {
    this.persistingReport.set(true);
    this.syncFeedback.set(null);
    try {
      const updated = await this.reportHistory.persistToGoogleSheets(reportId);
      if (updated.sheetsSyncStatus === 'synced') {
        this.syncFeedback.set({
          type: 'success',
          text: `Reporte ${updated.id} guardado correctamente en Google Sheets.`,
        });
      } else if (updated.sheetsSyncError) {
        this.syncFeedback.set({
          type: 'error',
          text: updated.sheetsSyncError,
        });
      }
    } finally {
      this.persistingReport.set(false);
    }
  }

  /** Recalcula los cruces contra `Supervisores` desde la ventana emergente. */
  protected recalculateSupervisors(): void {
    this.reportHistory.recalculateSupervisors();
  }

  /** Copia al portapapeles el JSON completo con las 11 columnas de `Registro`. */
  protected copyJson(report: SustainabilityReport): void {
    const payload = {
      ID: report.id,
      FECHA: report.fecha,
      TRANCRIPCION: report.transcripcion,
      'RESUMEN DE LA TRANSCRIPCION': report.resumen,
      'SIGUIENTES PASOS': report.siguientesPasos,
      TIENDA: report.tienda,
      'SUPERVISOR TIENDA': report.supervisorTienda,
      CIUDAD: report.ciudad || '',
      CORREO: report.correo || '',
      GERENTE: report.gerente || '',
      OPERADOR: report.operador || '',
    };
    this.copyToClipboard(JSON.stringify(payload, null, 2), 'json');
  }

  /** Copia al portapapeles el texto literal de la transcripción del reporte. */
  protected copyTranscription(report: SustainabilityReport): void {
    this.copyToClipboard(report.transcripcion, 'transcription');
  }

  /** Escribe texto en el portapapeles y muestra confirmación breve de 2 segundos. */
  private async copyToClipboard(text: string, fieldKey: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copiedField.set(fieldKey);
      setTimeout(() => {
        if (this.copiedField() === fieldKey) {
          this.copiedField.set(null);
        }
      }, 2000);
    } catch {
      // Ignore clipboard errors.
    }
  }

  /** Descarga el historial actualizado desde la pestaña `Registro` de Google Sheets. */
  protected async syncFromSheets(): Promise<void> {
    this.syncFeedback.set(null);
    try {
      const count = await this.reportHistory.syncRegistroFromSheets();
      this.syncFeedback.set({
        type: 'success',
        text: `Sincronizado con Google Sheets: ${count} fila(s) leídas desde "Registro".`,
      });
    } catch (err) {
      this.syncFeedback.set({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo leer la hoja Registro.',
      });
    }
  }

  /** Reintenta subir todos los reportes que quedaron en cola offline o con error de red. */
  protected async retryPending(): Promise<void> {
    this.retryingPending.set(true);
    this.syncFeedback.set(null);
    try {
      const result = await this.reportHistory.retryPendingSyncs();
      this.syncFeedback.set({
        type: result.failed === 0 ? 'success' : 'error',
        text: `Sincronización pendiente: ${result.synced} guardado(s) en Registro, ${result.failed} con error.`,
      });
    } finally {
      this.retryingPending.set(false);
    }
  }
}
