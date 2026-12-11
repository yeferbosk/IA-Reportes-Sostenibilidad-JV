import { Component, OnInit, inject, signal } from '@angular/core';
import { AudioAnalyzerComponent } from './components/audio-analyzer/audio-analyzer';
import { ReportHistoryComponent } from './components/report-history/report-history';
import { StatsPanelComponent } from './components/stats-panel/stats-panel';
import { StoreDirectoryComponent } from './components/store-directory/store-directory';
import { ConfigService } from './services/config.service';
import { ReportHistoryService } from './services/report-history.service';
import { SheetsService } from './services/sheets.service';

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

  protected readonly activeTab = signal<ActiveTab>('audio');

  ngOnInit(): void {
    void this.initializeBackendData();
  }

  protected openAudioWithSelectedReport(): void {
    this.activeTab.set('audio');
  }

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
