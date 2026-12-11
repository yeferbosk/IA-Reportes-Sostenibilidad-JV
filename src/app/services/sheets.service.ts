import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  StoreSupervisorEntry,
  SupervisorLookupResult,
  SustainabilityReport,
} from '../models/sustainability.models';
import {
  lookupSupervisorInDirectory,
  mapRowsToStoreSupervisors,
  parseCsvMatrix,
} from '../utils/store-matcher';
import { ConfigService } from './config.service';

const DIRECTORY_CACHE_KEY = 'jv_sost_directory_cache_v6';

interface CachedDirectory {
  entries: StoreSupervisorEntry[];
  syncedAt: string;
  sourceLabel: string;
}

interface SupervisoresApiResponse {
  entries: StoreSupervisorEntry[];
  syncedAt: string;
  sourceLabel: string;
}

interface RegistroApiResponse {
  reports: SustainabilityReport[];
}

/**
 * Servicio puente entre Angular y las funciones serverless de Google Sheets
 * (`/api/supervisores` y `/api/registro`), autenticadas mediante Cuenta de Servicio.
 */
@Injectable({ providedIn: 'root' })
export class SheetsService {
  private readonly http = inject(HttpClient);
  private readonly configService = inject(ConfigService);

  private readonly _entries = signal<StoreSupervisorEntry[]>([]);
  private readonly _loading = signal(false);
  private readonly _error = signal<string | null>(null);
  private readonly _lastSyncedAt = signal<string | null>(null);
  private readonly _sourceLabel = signal<string>('Cuenta de Servicio');

  readonly entries = this._entries.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly lastSyncedAt = this._lastSyncedAt.asReadonly();
  readonly sourceLabel = this._sourceLabel.asReadonly();

  constructor() {
    this.restoreCache();
  }

  /** Sincroniza el directorio `TIENDA -> SUPERVISOR` desde la pestaña `Supervisores`. */
  async syncDirectory(): Promise<StoreSupervisorEntry[]> {
    this._loading.set(true);
    this._error.set(null);

    try {
      const response = await firstValueFrom(
        this.http.get<SupervisoresApiResponse>('/api/supervisores'),
      );
      const entries = response.entries ?? [];
      this._entries.set(entries);
      this._lastSyncedAt.set(response.syncedAt ?? null);
      this._sourceLabel.set(response.sourceLabel || 'Cuenta de Servicio');
      this.saveCache({
        entries,
        syncedAt: response.syncedAt,
        sourceLabel: response.sourceLabel,
      });
      return entries;
    } catch (err) {
      const message = this.extractApiError(err);
      this._error.set(message);
      throw new Error(message);
    } finally {
      this._loading.set(false);
    }
  }

  /** Obtiene todos los reportes almacenados en la pestaña `Registro`. */
  async fetchRegistroReports(): Promise<SustainabilityReport[]> {
    try {
      const response = await firstValueFrom(
        this.http.get<RegistroApiResponse>('/api/registro'),
      );
      return response.reports ?? [];
    } catch (err) {
      throw new Error(this.extractApiError(err));
    }
  }

  /** Inserta una nueva fila en `Registro` (usado para reintentar envíos pendientes). */
  async appendRegistroReport(report: SustainabilityReport): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/registro', report));
    } catch (err) {
      throw new Error(this.extractApiError(err));
    }
  }

  /** Carga un directorio CSV en memoria; utilizado en pruebas unitarias y simulación local. */
  importLocalCsv(csvText: string, fileName: string): StoreSupervisorEntry[] {
    const entries = mapRowsToStoreSupervisors(parseCsvMatrix(csvText));
    this._entries.set(entries);
    this._sourceLabel.set(`CSV (${fileName})`);
    return entries;
  }

  /** Resuelve el supervisor correspondiente a una tienda dentro del directorio cargado. */
  lookupSupervisor(mentionedStore: string): SupervisorLookupResult {
    const hasConfiguredOrCached =
      this.configService.hasSheetsConfig() || this._entries().length > 0;
    return lookupSupervisorInDirectory(
      mentionedStore,
      this._entries(),
      hasConfiguredOrCached,
    );
  }

  private extractApiError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const bodyError = (err.error as { error?: string } | undefined)?.error;
      if (bodyError) return bodyError;
      if (err.status === 0 || err.status === 504) {
        return 'Las funciones /api no están activas en local. Inicia el proyecto con "npm start".';
      }
      return `Error del servidor (${err.status}): ${err.message}`;
    }
    return err instanceof Error ? err.message : 'Error inesperado consultando Google Sheets.';
  }

  private restoreCache(): void {
    try {
      const raw = localStorage.getItem(DIRECTORY_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as CachedDirectory;
      if (Array.isArray(parsed.entries) && parsed.entries.length > 0) {
        this._entries.set(parsed.entries);
        this._lastSyncedAt.set(parsed.syncedAt ?? null);
        this._sourceLabel.set(parsed.sourceLabel ?? 'Caché local');
      }
    } catch {
      // Ignore invalid cache.
    }
  }

  private saveCache(cache: CachedDirectory): void {
    try {
      localStorage.setItem(DIRECTORY_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Ignore storage quota errors.
    }
  }
}
