import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

/** Estado público de salud devuelto por `/api/health` sin exponer credenciales. */
export interface ServerHealthStatus {
  ok: boolean;
  geminiConfigured: boolean;
  geminiModel: string;
  sheetsConfigured: boolean;
  serviceAccountEmail: string;
  hasPrivateKey: boolean;
  serviceAccountSource: string | null;
  googleSheetsId: string;
  supervisorsSheetName: string;
  registroSheetName: string;
}

/**
 * Mantiene el estado reactivo (Signals) de conectividad con las funciones serverless `/api`,
 * validando si Gemini y la Cuenta de Servicio de Google Sheets están listas en el servidor.
 */
@Injectable({ providedIn: 'root' })
export class ConfigService {
  private readonly http = inject(HttpClient);

  private readonly _health = signal<ServerHealthStatus>({
    ok: false,
    geminiConfigured: false,
    geminiModel: environment.geminiModel || 'gemini-2.5-flash',
    sheetsConfigured: false,
    serviceAccountEmail: '',
    hasPrivateKey: false,
    serviceAccountSource: null,
    googleSheetsId: environment.googleSheetsId,
    supervisorsSheetName: environment.supervisorsSheetName || 'Supervisores',
    registroSheetName: environment.registroSheetName || 'Registro',
  });

  private readonly _healthLoaded = signal(false);
  private readonly _apiReachable = signal(false);

  readonly health = this._health.asReadonly();
  readonly healthLoaded = this._healthLoaded.asReadonly();
  readonly apiReachable = this._apiReachable.asReadonly();

  readonly hasGeminiKey = computed(() => this._health().geminiConfigured);
  readonly hasSheetsConfig = computed(() => this._health().sheetsConfigured);
  readonly canWriteToSheets = computed(() => this._health().sheetsConfigured);

  /** Consulta `/api/health` al iniciar la aplicación para conocer el estado de `.env` / Netlify. */
  async loadServerHealth(): Promise<ServerHealthStatus | null> {
    try {
      const status = await firstValueFrom(
        this.http.get<ServerHealthStatus>('/api/health'),
      );
      this._health.set(status);
      this._apiReachable.set(true);
      this._healthLoaded.set(true);
      return status;
    } catch {
      this._apiReachable.set(false);
      this._healthLoaded.set(true);
      return null;
    }
  }
}
