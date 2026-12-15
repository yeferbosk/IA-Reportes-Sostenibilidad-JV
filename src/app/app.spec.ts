/**
 * @fileoverview Pruebas unitarias de montaje e identidad visual del componente raíz `App`.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { UserSessionService } from './services/user-session.service';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient()],
    }).compileComponents();
  });

  // Verifica la instanciación básica del componente standalone raíz.
  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render Juan Valdez Sostenibilidad Procafecol header and user greeting', async () => {
    const session = TestBed.inject(UserSessionService);
    session.setLocalUsers([
      { nombre: 'Yeferson Alejandro Acosta Millan', cargo: 'Supervisor' },
      { nombre: 'Braulio Moreno Aguila', cargo: 'Director Area' },
    ]);
    session.selectUserByName('Yeferson Alejandro Acosta Millan');

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Juan Valdez');
    expect(compiled.textContent).toContain('IA Sostenibilidad Procafecol');
    expect(compiled.textContent).toContain('Hola, Yeferson Alejandro Acosta Millan');
    expect(compiled.textContent).toContain('Supervisor');
    const logo = compiled.querySelector<HTMLImageElement>('img.brand-logo-img');
    expect(logo?.getAttribute('src')).toBe('assets/logo_juan_valdez.png');

    // Al pulsar el botón de usuario en la barra roja, permite cambiar la persona en sesión.
    const userChipBtn = compiled.querySelector<HTMLButtonElement>('.user-chip-btn');
    expect(userChipBtn).toBeTruthy();
    userChipBtn!.click();
    fixture.detectChanges();

    const modal = compiled.querySelector<HTMLElement>('.jv-user-modal');
    expect(modal).toBeTruthy();
    const secondOption = Array.from(modal!.querySelectorAll<HTMLButtonElement>('.jv-user-option')).find((b) =>
      b.textContent?.includes('Braulio Moreno Aguila'),
    );
    expect(secondOption).toBeTruthy();
    secondOption!.click();
    fixture.detectChanges();

    expect(compiled.querySelector('.jv-user-modal')).toBeNull();
    expect(userChipBtn!.textContent).toContain('Hola, Braulio Moreno Aguila');
    expect(userChipBtn!.textContent).toContain('Director Area');
  });
});
