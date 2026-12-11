/**
 * @fileoverview Pruebas unitarias de montaje e identidad visual del componente raíz `App`.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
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

  it('should render Juan Valdez Sostenibilidad Procafecol header', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Juan Valdez');
    expect(compiled.textContent).toContain('IA Sostenibilidad Procafecol');
    const logo = compiled.querySelector<HTMLImageElement>('img.brand-logo-img');
    expect(logo?.getAttribute('src')).toBe('assets/logo_juan_valdez.png');
  });
});
