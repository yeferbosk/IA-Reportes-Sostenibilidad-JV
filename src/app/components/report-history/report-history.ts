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

  @Output() readonly inspectReport = new EventEmitter<string>();

  protected readonly searchQuery = signal('');
  protected readonly storeFilter = signal<'all' | 'with-store' | 'without-store' | 'pending'>(
    'all',
  );
  protected readonly syncFeedback = signal<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  protected readonly retryingPending = signal(false);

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

  protected openReport(id: string): void {
    this.reportHistory.selectReport(id);
    this.inspectReport.emit(id);
  }

  protected deleteReport(id: string, event: Event): void {
    event.stopPropagation();
    this.reportHistory.deleteReport(id);
  }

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
