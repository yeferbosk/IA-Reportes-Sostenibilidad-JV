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

  /** Snapshot reactivo de salud devuelto por la última consulta a `/api/health`. */
  readonly health = this._health.asReadonly();
  /** Indica si ya finalizó al menos un chequeo inicial contra el backend serverless. */
  readonly healthLoaded = this._healthLoaded.asReadonly();
  /** Verdadero cuando las Netlify Functions respondieron correctamente por HTTP. */
  readonly apiReachable = this._apiReachable.asReadonly();

  /** Señal derivada que confirma si `GEMINI_API_KEY` está configurada en servidor. */
  readonly hasGeminiKey = computed(() => this._health().geminiConfigured);
  /** Señal derivada que confirma si la Cuenta de Servicio de Google Sheets está activa. */
  readonly hasSheetsConfig = computed(() => this._health().sheetsConfigured);
  /** Alias semántico que habilita escrituras directas en la pestaña `Registro`. */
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
