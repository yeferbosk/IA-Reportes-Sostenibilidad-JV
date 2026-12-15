import { Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { AudioAnalyzerComponent } from './components/audio-analyzer/audio-analyzer';
import { ReportHistoryComponent } from './components/report-history/report-history';
import { StatsPanelComponent } from './components/stats-panel/stats-panel';
import { StoreDirectoryComponent } from './components/store-directory/store-directory';
import { ReportUser } from './models/sustainability.models';
import { ConfigService } from './services/config.service';
import { ReportHistoryService } from './services/report-history.service';
import { SheetsService } from './services/sheets.service';
import { UserSessionService } from './services/user-session.service';

/** Identificadores de las cuatro vistas principales accesibles desde la navegación. */
type ActiveTab = 'audio' | 'reports' | 'stats' | 'directory';

/**
 * Componente raíz responsive (Mobile-First) del aplicativo Juan Valdez® Sostenibilidad Procafecol.
 * Coordina la navegación entre paneles, el selector superior de sesión (`Usuarios`) y la
 * sincronización inicial de `Supervisores`, `Usuarios` y `Registro` al arrancar.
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
  protected readonly userSession = inject(UserSessionService);

  /** Pestaña activa en la vista actual (`audio` por defecto para grabación inmediata en móvil). */
  protected readonly activeTab = signal<ActiveTab>('audio');
  /** Controla la ventana rápida de selección de usuario desde la cabecera fija. */
  protected readonly userPickerOpen = signal(false);

  /** Cierra el selector modal de usuario al presionar la tecla Escape. */
  @HostListener('document:keydown.escape')
  protected onEscapeKey(): void {
    if (this.userPickerOpen()) {
      this.userPickerOpen.set(false);
    }
  }

  /** Al montar la app, verifica conectividad `/api/health` y precarga catálogos y `Registro`. */
  ngOnInit(): void {
    void this.initializeBackendData();
  }

  /** Alterna el selector rápido de usuario en la cabecera superior. */
  protected toggleUserPicker(): void {
    this.userPickerOpen.update((open) => !open);
  }

  /** Cierra el selector rápido de usuario. */
  protected closeUserPicker(): void {
    this.userPickerOpen.set(false);
  }

  /** Selecciona el usuario desde la lista de tarjetas y cierra el selector. */
  protected selectSessionUser(user: ReportUser): void {
    this.userSession.selectUser(user);
    this.userPickerOpen.set(false);
  }

  /** Fuerza una recarga de la pestaña `Usuarios` desde Google Sheets. */
  protected async refreshUsers(): Promise<void> {
    try {
      await this.userSession.syncUsers();
    } catch {
      // El error queda expuesto reactivamente en userSession.error().
    }
  }

  /**
   * Secuencia inicial de sincronización contra Netlify Functions:
   * 1) consulta estado del entorno (`/api/health`),
   * 2) actualiza en paralelo `Supervisores` y `Usuarios`,
   * 3) recalcula asignaciones locales y descarga el historial remoto de `Registro`.
   */
  private async initializeBackendData(): Promise<void> {
    const health = await this.configService.loadServerHealth();
    if (!health?.sheetsConfigured) {
      return;
    }

    await Promise.allSettled([
      this.sheetsService.syncDirectory(),
      this.userSession.syncUsers(),
    ]);

    this.reportHistory.recalculateSupervisors();

    try {
      await this.reportHistory.syncRegistroFromSheets();
    } catch {
      // Mantiene caché local si Registro aún no responde.
    }
  }
}
