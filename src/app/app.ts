import { Component, OnInit, inject, signal } from '@angular/core';
import { AudioAnalyzerComponent } from './components/audio-analyzer/audio-analyzer';
import { ReportHistoryComponent } from './components/report-history/report-history';
import { StatsPanelComponent } from './components/stats-panel/stats-panel';
import { StoreDirectoryComponent } from './components/store-directory/store-directory';
import { ConfigService } from './services/config.service';
import { ReportHistoryService } from './services/report-history.service';
import { SheetsService } from './services/sheets.service';

/** Identificadores de las cuatro vistas principales accesibles desde la navegación. */
type ActiveTab = 'audio' | 'reports' | 'stats' | 'directory';

/**
 * Componente raíz responsive (Mobile-First) del aplicativo Juan Valdez® Sostenibilidad Procafecol.
 * Coordina la navegación entre paneles (barra inferior móvil / pestañas desktop) y la
 * sincronización inicial de `Supervisores` y `Registro` al arrancar.
 */
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    AudioAnalyzerComponent,
    ReportHistoryComponent,
    StatsPanelComponent,
    StoreDirectoryComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  protected readonly configService = inject(ConfigService);
  protected readonly sheetsService = inject(SheetsService);
  protected readonly reportHistory = inject(ReportHistoryService);

  /** Pestaña activa en la vista actual (`audio` por defecto para grabación inmediata en móvil). */
  protected readonly activeTab = signal<ActiveTab>('audio');

  /** Al montar la app, verifica conectividad `/api/health` y precarga `Supervisores` y `Registro`. */
  ngOnInit(): void {
    void this.initializeBackendData();
  }

  /** Regresa a la vista de audio tras seleccionar una ficha en el historial para inspeccionar su detalle. */
  protected openAudioWithSelectedReport(): void {
    this.activeTab.set('audio');
  }

  /**
   * Secuencia inicial de sincronización contra Netlify Functions:
   * 1) consulta estado del entorno (`/api/health`),
   * 2) actualiza el directorio `Supervisores` y recalcula asignaciones locales,
   * 3) descarga el historial remoto de `Registro`.
   */
  private async initializeBackendData(): Promise<void> {
    const health = await this.configService.loadServerHealth();
    if (!health?.sheetsConfigured) {
      return;
    }

    try {
      await this.sheetsService.syncDirectory();
      this.reportHistory.recalculateSupervisors();
    } catch {
      // El detalle de conexión se muestra en Tiendas si falla.
    }

    try {
      await this.reportHistory.syncRegistroFromSheets();
    } catch {
      // Mantiene caché local si Registro aún no responde.
    }
  }
}
