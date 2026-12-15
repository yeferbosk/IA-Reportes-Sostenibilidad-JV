import { Component, computed, inject, signal } from '@angular/core';
import { ReportHistoryService } from '../../services/report-history.service';
import { SheetsService } from '../../services/sheets.service';
import { isNoStoreMentioned } from '../../utils/formatters';

/** Fila normalizada para renderizar barras comparativas por tienda o supervisor. */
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

  /** Mensaje de estado mostrado al refrescar métricas desde Google Sheets. */
  protected readonly feedback = signal<string | null>(null);

  /** Conteo total de reportes actualmente cargados en el tablero. */
  protected readonly totalReports = computed(() => this.reportHistory.reports().length);

  /** Número de reportes en los que se identificó una tienda Juan Valdez®. */
  protected readonly withStoreCount = computed(
    () => this.reportHistory.reports().filter((r) => !isNoStoreMentioned(r.tienda)).length,
  );

  /** Número de reportes generales sin mención específica de tienda. */
  protected readonly withoutStoreCount = computed(
    () => this.totalReports() - this.withStoreCount(),
  );

  /** Cantidad de reportes confirmados exitosamente en la pestaña `Registro`. */
  protected readonly syncedCount = computed(
    () => this.reportHistory.reports().filter((r) => r.sheetsSyncStatus === 'synced').length,
  );

  /** Total de tiendas distintas que aparecen en los reportes capturados. */
  protected readonly uniqueStoresCount = computed(() => {
    const stores = new Set<string>();
    for (const r of this.reportHistory.reports()) {
      if (!isNoStoreMentioned(r.tienda)) {
        stores.add(r.tienda);
      }
    }
    return stores.size;
  });

  /** Total de supervisores únicos asignados automáticamente mediante coincidencia exacta/difusa. */
  protected readonly uniqueSupervisorsCount = computed(() => {
    const supervisors = new Set<string>();
    for (const r of this.reportHistory.reports()) {
      if (r.supervisorMatchStatus === 'matched' && r.supervisorTienda) {
        supervisors.add(r.supervisorTienda);
      }
    }
    return supervisors.size;
  });

  /** Porcentaje de audios donde se logró detectar una tienda específica. */
  protected readonly storeCoveragePercent = computed(() => {
    const total = this.totalReports();
    if (total === 0) return 0;
    return Math.round((this.withStoreCount() / total) * 100);
  });

  /** Top 6 de tiendas (o categoría `Sin tienda mencionada`) con mayor volumen de reportes. */
  protected readonly topStores = computed<BreakdownRow[]>(() => {
    const counts = new Map<string, { count: number; sublabel: string }>();
    for (const r of this.reportHistory.reports()) {
      const label = r.tienda;
      const existing = counts.get(label);
      if (existing) {
        existing.count++;
      } else {
        const sublabel = r.ciudad
          ? `${r.ciudad} · ${r.supervisorTienda}`
          : r.supervisorTienda;
        counts.set(label, { count: 1, sublabel });
      }
    }
    const max = Math.max(...Array.from(counts.values()).map((v) => v.count), 1);
    return Array.from(counts.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 6)
      .map(([label, data]) => ({
        label,
        sublabel: data.sublabel,
        count: data.count,
        percent: Math.round((data.count / max) * 100),
      }));
  });

  /** Top 6 de supervisores ordenados por cantidad de reportes asignados en tiendas reconocidas. */
  protected readonly topSupervisors = computed<BreakdownRow[]>(() => {
    const counts = new Map<string, number>();
    for (const r of this.reportHistory.reports()) {
      if (r.supervisorMatchStatus !== 'matched') continue;
      counts.set(r.supervisorTienda, (counts.get(r.supervisorTienda) ?? 0) + 1);
    }
    return this.mapCountsToRows(counts);
  });

  /** Top 6 de regionales con mayor volumen de reportes registrados. */
  protected readonly topRegionals = computed<BreakdownRow[]>(() =>
    this.buildFieldBreakdown((r) => r.regional),
  );

  /** Top 6 de segmentos comerciales con mayor volumen de reportes. */
  protected readonly topSegments = computed<BreakdownRow[]>(() =>
    this.buildFieldBreakdown((r) => r.segmento),
  );

  /** Distribución de reportes según quién reportó la novedad (`Usuarios`). */
  protected readonly topReporters = computed<BreakdownRow[]>(() =>
    this.buildFieldBreakdown((r) =>
      r.reportadoPor && r.reportadoPor !== 'Sin usuario asignado' ? r.reportadoPor : undefined,
    ),
  );

  /** Top 6 de ciudades con más reportes registrados. */
  protected readonly topCities = computed<BreakdownRow[]>(() =>
    this.buildFieldBreakdown((r) => r.ciudad),
  );

  /** Distribución de reportes por tipo de operador (Propia, Cine Colombia, etc.). */
  protected readonly topOperators = computed<BreakdownRow[]>(() =>
    this.buildFieldBreakdown((r) => r.operador),
  );

  /** Agrupa valores no vacíos de un campo textual en un ranking Top 6 normalizado al máximo. */
  private buildFieldBreakdown(
    selector: (report: ReturnType<ReportHistoryService['reports']>[number]) => string | undefined,
  ): BreakdownRow[] {
    const counts = new Map<string, number>();
    for (const r of this.reportHistory.reports()) {
      const value = (selector(r) || '').trim();
      if (!value) continue;
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return this.mapCountsToRows(counts);
  }

  /** Ordena descendentemente conteos por etiqueta y calcula porcentajes relativos [0..100]. */
  private mapCountsToRows(counts: Map<string, number>): BreakdownRow[] {
    const max = Math.max(...Array.from(counts.values()), 1);
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => ({
        label,
        count,
        percent: Math.round((count / max) * 100),
      }));
  }

  /** Consulta de nuevo la pestaña `Registro` en Google Sheets para recalcular todos los KPI. */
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
