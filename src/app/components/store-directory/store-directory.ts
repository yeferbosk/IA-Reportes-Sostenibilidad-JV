import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ReportHistoryService } from '../../services/report-history.service';
import { SheetsService } from '../../services/sheets.service';

/**
 * Visualizador del maestro `Supervisores` (`TIENDA -> SUPERVISOR`) sincronizado desde
 * Google Sheets, con probador en vivo del algoritmo de emparejamiento difuso.
 */
@Component({
  selector: 'app-store-directory',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './store-directory.html',
  styleUrl: './store-directory.scss',
})
export class StoreDirectoryComponent {
  protected readonly sheetsService = inject(SheetsService);
  private readonly reportHistory = inject(ReportHistoryService);

  /** Término de búsqueda para filtrar la tabla `TIENDA -> SUPERVISOR`. */
  protected readonly searchTerm = signal('');
  /** Entrada manual del simulador para probar coincidencias exactas o difusas de tiendas. */
  protected readonly testStoreInput = signal('');
  /** Mensaje de confirmación o error tras refrescar el directorio desde Sheets. */
  protected readonly localFeedback = signal<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  /** Entradas de `Supervisores` filtradas por CECO, tienda, regional, segmento, formato, supervisor, gerente o ciudad. */
  protected readonly filteredEntries = computed(() => {
    const q = this.searchTerm().trim().toLowerCase();
    const list = this.sheetsService.entries();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.ceco.toLowerCase().includes(q) ||
        item.tienda.toLowerCase().includes(q) ||
        item.ciudad.toLowerCase().includes(q) ||
        item.regional.toLowerCase().includes(q) ||
        item.segmento.toLowerCase().includes(q) ||
        item.formato.toLowerCase().includes(q) ||
        item.supervisor.toLowerCase().includes(q) ||
        item.gerente.toLowerCase().includes(q) ||
        item.correo.toLowerCase().includes(q) ||
        item.operador.toLowerCase().includes(q),
    );
  });

  /** Resultado en tiempo real del algoritmo difuso para el texto escrito en el probador. */
  protected readonly testLookupResult = computed(() => {
    const query = this.testStoreInput().trim();
    if (!query) return null;
    return this.sheetsService.lookupSupervisor(query);
  });

  /** Fuerza una lectura fresca de `Supervisores` en Sheets y recalcula los reportes locales. */
  protected async syncFromGoogleSheets(): Promise<void> {
    this.localFeedback.set(null);
    try {
      const rows = await this.sheetsService.syncDirectory();
      this.reportHistory.recalculateSupervisors();
      this.localFeedback.set({
        type: 'success',
        text: `Sincronización completada: ${rows.length} tiendas y supervisores actualizados.`,
      });
    } catch (err) {
      this.localFeedback.set({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error sincronizando Google Sheets.',
      });
    }
  }
}
