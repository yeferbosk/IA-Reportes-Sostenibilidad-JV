import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ReportUser } from '../models/sustainability.models';

/** Clave de caché local para el catálogo de usuarios (`NOMBRE`, `CARGO`). */
const USERS_CACHE_KEY = 'jv_sost_users_cache_v1';
/** Clave de sesión local para recordar la persona que reporta en este dispositivo. */
const ACTIVE_USER_KEY = 'jv_sost_active_user_v1';

interface CachedUsers {
  users: ReportUser[];
  syncedAt: string;
  sourceLabel: string;
}

interface UsuariosApiResponse {
  users: ReportUser[];
  syncedAt: string;
  sourceLabel: string;
}

/**
 * Gestiona la identidad de sesión activa del área de Sostenibilidad sincronizada desde
 * la pestaña `Usuarios` de Google Sheets (`NOMBRE` y `CARGO`) y persistida en el navegador.
 */
@Injectable({ providedIn: 'root' })
export class UserSessionService {
  private readonly http = inject(HttpClient);

  private readonly _users = signal<ReportUser[]>(this.restoreCachedUsers());
  private readonly _selectedUser = signal<ReportUser | null>(this.restoreSelectedUser());
  private readonly _loading = signal(false);
  private readonly _error = signal<string | null>(null);
  private readonly _lastSyncedAt = signal<string | null>(null);
  private readonly _sourceLabel = signal<string>('Cuenta de Servicio');

  /** Listado completo de usuarios habilitados para reportar novedades. */
  readonly users = this._users.asReadonly();
  /** Usuario actualmente seleccionado en sesión (`QUIÉN REPORTA LA NOVEDAD`). */
  readonly selectedUser = this._selectedUser.asReadonly();
  /** Indica si hay una sincronización en curso contra `/api/usuarios`. */
  readonly loading = this._loading.asReadonly();
  /** Último error al consultar la pestaña `Usuarios`, o `null`. */
  readonly error = this._error.asReadonly();
  /** Marca temporal de la última sincronización exitosa de `Usuarios`. */
  readonly lastSyncedAt = this._lastSyncedAt.asReadonly();
  /** Etiqueta del origen actual de usuarios. */
  readonly sourceLabel = this._sourceLabel.asReadonly();

  /** Verdadero cuando ya existe una persona seleccionada para firmar los reportes. */
  readonly hasActiveUser = computed(() => Boolean(this._selectedUser()));

  /** Primer nombre formateado para mostrar el saludo breve en la barra superior (`Hola, <Nombre>`). */
  readonly firstName = computed(() => {
    const full = this._selectedUser()?.nombre.trim() ?? '';
    return full ? full.split(/\s+/)[0] : '';
  });

  /** Sincroniza el listado `NOMBRE -> CARGO` desde `GET /api/usuarios`. */
  async syncUsers(): Promise<ReportUser[]> {
    this._loading.set(true);
    this._error.set(null);

    try {
      const response = await firstValueFrom(
        this.http.get<UsuariosApiResponse>('/api/usuarios'),
      );
      const users = (response.users ?? []).filter((u) => Boolean(u?.nombre?.trim()));
      this._users.set(users);
      this._lastSyncedAt.set(response.syncedAt ?? null);
      this._sourceLabel.set(response.sourceLabel || 'Cuenta de Servicio');
      this.saveCachedUsers({
        users,
        syncedAt: response.syncedAt,
        sourceLabel: response.sourceLabel,
      });

      // Actualiza el cargo del usuario seleccionado si sigue vigente en Google Sheets.
      const current = this._selectedUser();
      if (current) {
        const refreshed = users.find(
          (u) => u.nombre.toLowerCase() === current.nombre.toLowerCase(),
        );
        if (refreshed) {
          this.selectUser(refreshed);
        }
      }

      return users;
    } catch (err) {
      const message = this.extractApiError(err);
      this._error.set(message);
      throw new Error(message);
    } finally {
      this._loading.set(false);
    }
  }

  /** Selecciona explícitamente qué persona del equipo tiene la sesión iniciada. */
  selectUser(user: ReportUser | null): void {
    this._selectedUser.set(user);
    try {
      if (user) {
        localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(ACTIVE_USER_KEY);
      }
    } catch {
      // Ignore storage errors.
    }
  }

  /** Selecciona el usuario cuyo nombre coincide con el valor del `<select>`. */
  selectUserByName(nombre: string): void {
    const trimmed = nombre.trim();
    if (!trimmed) {
      this.selectUser(null);
      return;
    }
    const found = this._users().find(
      (u) => u.nombre.toLowerCase() === trimmed.toLowerCase(),
    );
    if (found) {
      this.selectUser(found);
    }
  }

  /** Resuelve el cargo asociado a un nombre cuando viene desde un reporte remoto. */
  findCargoByName(nombre: string | undefined): string | undefined {
    const clean = (nombre ?? '').trim().toLowerCase();
    if (!clean) return undefined;
    return this._users().find((u) => u.nombre.toLowerCase() === clean)?.cargo;
  }

  /** Carga usuarios en memoria (usado en pruebas unitarias sin backend). */
  setLocalUsers(users: ReportUser[]): void {
    this._users.set(users);
  }

  private extractApiError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const bodyError = (err.error as { error?: string } | undefined)?.error;
      if (bodyError) return bodyError;
      if (err.status === 0 || err.status === 504) {
        return 'Las funciones /api no están activas en local. Inicia con "npm start".';
      }
      return `Error del servidor (${err.status}): ${err.message}`;
    }
    return err instanceof Error ? err.message : 'Error consultando la pestaña Usuarios.';
  }

  private restoreCachedUsers(): ReportUser[] {
    try {
      const raw = localStorage.getItem(USERS_CACHE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CachedUsers;
      return Array.isArray(parsed?.users) ? parsed.users : [];
    } catch {
      return [];
    }
  }

  private saveCachedUsers(cache: CachedUsers): void {
    try {
      localStorage.setItem(USERS_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Ignore storage quota errors.
    }
  }

  private restoreSelectedUser(): ReportUser | null {
    try {
      const raw = localStorage.getItem(ACTIVE_USER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ReportUser;
      return parsed?.nombre ? parsed : null;
    } catch {
      return null;
    }
  }
}
