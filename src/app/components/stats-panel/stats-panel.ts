import { Component, computed, inject, signal } from '@angular/core';
import { ReportHistoryService } from '../../services/report-history.service';
import { SheetsService } from '../../services/sheets.service';
import { isNoStoreMentioned } from '../../utils/formatters';

interface BreakdownRow {
  label: string;
  sublabel?: string;
  count: number;
  percent: number;
}

/**
 * Tablero de métricas de Sostenibilidad Procafecol calculadas en tiempo real sobre los
 * registros almacenados en `Registro` (cobertura de tiendas y carga por supervisor).
 */
@Component({
  selector: 'app-stats-panel',
  standalone: true,
  imports: [],
  templateUrl: './stats-panel.html',
  styleUrl: './stats-panel.scss',
})
export class StatsPanelComponent {
  protected readonly reportHistory = inject(ReportHistoryService);
  protected readonly sheetsService = inject(SheetsService);

  protected readonly feedback = signal<string | null>(null);

  protected readonly totalReports = computed(() => this.reportHistory.reports().length);

  protected readonly withStoreCount = computed(
    () => this.reportHistory.reports().filter((r) => !isNoStoreMentioned(r.tienda)).length,
  );

  protected readonly withoutStoreCount = computed(
    () => this.totalReports() - this.withStoreCount(),
  );

  protected readonly syncedCount = computed(
    () => this.reportHistory.reports().filter((r) => r.sheetsSyncStatus === 'synced').length,
  );

  protected readonly uniqueStoresCount = computed(() => {
    const stores = new Set<string>();
    for (const r of this.reportHistory.reports()) {
      if (!isNoStoreMentioned(r.tienda)) {
        stores.add(r.tienda);
      }
    }
    return stores.size;
  });

  protected readonly uniqueSupervisorsCount = computed(() => {
    const supervisors = new Set<string>();
    for (const r of this.reportHistory.reports()) {
      if (r.supervisorMatchStatus === 'matched' && r.supervisorTienda) {
        supervisors.add(r.supervisorTienda);
      }
    }
    return supervisors.size;
  });

  protected readonly storeCoveragePercent = computed(() => {
    const total = this.totalReports();
    if (total === 0) return 0;
    return Math.round((this.withStoreCount() / total) * 100);
  });

  protected readonly topStores = computed<BreakdownRow[]>(() => {
    const counts = new Map<string, { count: number; supervisor: string }>();
    for (const r of this.reportHistory.reports()) {
      const label = r.tienda;
      const existing = counts.get(label);
      if (existing) {
        existing.count++;
      } else {
        counts.set(label, { count: 1, supervisor: r.supervisorTienda });
      }
    }
    const max = Math.max(...Array.from(counts.values()).map((v) => v.count), 1);
    return Array.from(counts.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 6)
      .map(([label, data]) => ({
        label,
        sublabel: data.supervisor,
        count: data.count,
        percent: Math.round((data.count / max) * 100),
      }));
  });

  protected readonly topSupervisors = computed<BreakdownRow[]>(() => {
    const counts = new Map<string, number>();
    for (const r of this.reportHistory.reports()) {
      if (r.supervisorMatchStatus !== 'matched') continue;
      counts.set(r.supervisorTienda, (counts.get(r.supervisorTienda) ?? 0) + 1);
    }
    const max = Math.max(...Array.from(counts.values()), 1);
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => ({
        label,
        count,
        percent: Math.round((count / max) * 100),
      }));
  });

  protected async refreshFromRegistro(): Promise<void> {
    this.feedback.set(null);
    try {
      const count = await this.reportHistory.syncRegistroFromSheets();
      this.feedback.set(`Estadísticas actualizadas desde Google Sheets (${count} filas en Registro).`);
    } catch (err) {
      this.feedback.set(
        err instanceof Error ? err.message : 'No se pudo actualizar desde Registro.',
      );
    }
  }
}
