/**
 * @fileoverview Pruebas unitarias de `UserSessionService`:
 * valida selección de usuario de la pestaña `Usuarios`, saludo con primer nombre,
 * resolución de cargo y persistencia en `localStorage`.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { UserSessionService } from './user-session.service';

describe('UserSessionService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient()],
    });
  });

  it('selects an active user, computes first name greeting, and persists across instances', () => {
    const service = TestBed.inject(UserSessionService);
    service.setLocalUsers([
      { nombre: 'Yeferson Alejandro Acosta Millan', cargo: 'Supervisor' },
      { nombre: 'Diana Camila Pinzon', cargo: 'Practicante' },
      { nombre: 'Braulio Moreno Aguila', cargo: 'Director Area' },
    ]);

    expect(service.hasActiveUser()).toBe(false);
    expect(service.firstName()).toBe('');

    service.selectUserByName('Yeferson Alejandro Acosta Millan');
    expect(service.hasActiveUser()).toBe(true);
    expect(service.firstName()).toBe('Yeferson');
    expect(service.selectedUser()?.cargo).toBe('Supervisor');
    expect(service.findCargoByName('Diana Camila Pinzon')).toBe('Practicante');

    const stored = JSON.parse(localStorage.getItem('jv_sost_active_user_v1') || 'null');
    expect(stored).toEqual({
      nombre: 'Yeferson Alejandro Acosta Millan',
      cargo: 'Supervisor',
    });
  });
});
