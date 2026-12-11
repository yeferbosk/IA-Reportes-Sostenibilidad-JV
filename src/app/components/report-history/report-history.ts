import { Component, EventEmitter, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ReportHistoryService } from '../../services/report-history.service';
import { isNoStoreMentioned } from '../../utils/formatters';

/**
 * Panel de trazabilidad sincronizado con la pestaña `Registro` de Google Sheets.
 * Permite buscar, filtrar por tienda/estado pendiente, reintentar sincronizaciones y exportar CSV.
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

  /** Emite el ID del reporte cuando el usuario toca una tarjeta para ver su detalle completo. */
  @Output() readonly inspectReport = new EventEmitter<string>();

  /** Texto libre para filtrar por ID, tienda, supervisor, resumen o transcripción. */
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
        r.resumen.toLowerCase().includes(q) ||
        r.transcripcion.toLowerCase().includes(q)
      );
    });
  });

  /** Selecciona un reporte del historial y notifica al componente padre para abrir su ficha. */
  protected openReport(id: string): void {
    this.reportHistory.selectReport(id);
    this.inspectReport.emit(id);
  }

  /** Elimina un reporte de la caché local sin propagar el clic hacia `openReport`. */
  protected deleteReport(id: string, event: Event): void {
    event.stopPropagation();
    this.reportHistory.deleteReport(id);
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
