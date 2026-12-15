/**
 * @fileoverview Pruebas unitarias de `AudioAnalyzerComponent`:
 * verifica la eliminación de la sección demo offline y "Copiar JSON", la validación
 * previa de usuario activo, la ventana emergente con chulito tras analizar un audio
 * y el desplazamiento automático hacia la ficha inferior del resultado.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SustainabilityReport } from '../../models/sustainability.models';
import { GeminiAudioService } from '../../services/gemini-audio.service';
import { UserSessionService } from '../../services/user-session.service';
import { AudioAnalyzerComponent } from './audio-analyzer';

describe('AudioAnalyzerComponent', () => {
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  const mockReport: SustainabilityReport = {
    id: 'JV-SOST-20261214-010',
    fecha: '2026/12/14:22:25:00',
    transcripcion: 'Reporte de visita en TJV AEROP CUCUTA 2.',
    resumen: 'Se verificó separación orgánica en punto ecológico.',
    siguientesPasos: ['Reponer bolsas verdes', 'Validar señalética'],
    tienda: 'TJV AEROP CUCUTA 2',
    reportadoPor: 'Yeferson Alejandro Acosta Millan',
    reportadoPorCargo: 'Supervisor',
    supervisorTienda: 'Walter Tolosa',
    supervisorMatchStatus: 'matched',
    matchedSheetStoreName: 'TJV AEROP CUCUTA 2',
    ceco: '4111326',
    ciudad: 'Cúcuta',
    regional: 'Antioquia/ Santander',
    segmento: 'AEROPUERTO Y TERMINAL',
    formato: 'BARRA',
    correo: 'aeropuertocucuta2.jv@juanvaldezcafe.com',
    gerente: 'Diego Muñoz',
    categoriaSostenibilidad: 'Gestión de Residuos',
    prioridad: 'Media',
    audioFileName: 'visita.mp3',
    modelUsed: 'gemini-2.5-flash',
    sheetsSyncStatus: 'synced',
  };

  beforeEach(async () => {
    localStorage.clear();
    URL.createObjectURL = vi.fn(() => 'blob:mock-audio');
    URL.revokeObjectURL = vi.fn();

    await TestBed.configureTestingModule({
      imports: [AudioAnalyzerComponent],
      providers: [provideHttpClient()],
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('omits demo buttons and Copy JSON, validates active user, and shows checkmark popup with auto-scroll', async () => {
    vi.useFakeTimers();
    const scrollIntoViewMock = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    const gemini = TestBed.inject(GeminiAudioService);
    const analyzeSpy = vi
      .spyOn(gemini, 'analyzeAudio')
      .mockResolvedValue({ report: mockReport, warning: null });

    const fixture = TestBed.createComponent(AudioAnalyzerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).not.toContain('Prueba rápida sin consumir API');
    expect(host.textContent).not.toContain('Demo con tienda');
    expect(host.querySelector('.mic-ring-outer')).toBeTruthy();

    // Carga de audio simulada mediante el input de archivo del dispositivo.
    const fileInput = host.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).toBeTruthy();
    const audioFile = new File(['mock-audio'], 'visita.mp3', { type: 'audio/mp3' });
    Object.defineProperty(fileInput!, 'files', { value: [audioFile], configurable: true });
    fileInput!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const sendBtn = host.querySelector<HTMLButtonElement>('button.send-btn');
    expect(sendBtn).toBeTruthy();

    // Sin usuario en sesión debe advertir sin descartar el audio ni llamar a Gemini.
    sendBtn!.click();
    await Promise.resolve();
    fixture.detectChanges();
    expect(analyzeSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain('selecciona arriba qué persona');

    // Con usuario seleccionado ejecuta el flujo completo y abre el popup con chulito.
    const userSession = TestBed.inject(UserSessionService);
    userSession.selectUser({ nombre: 'Yeferson Alejandro Acosta Millan', cargo: 'Supervisor' });
    fixture.detectChanges();

    sendBtn!.click();
    await vi.advanceTimersByTimeAsync(120);
    fixture.detectChanges();

    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('Copiar JSON');

    const popup = host.querySelector<HTMLElement>('.jv-success-card');
    expect(popup).toBeTruthy();
    expect(popup!.querySelector('.jv-check-circle svg')).toBeTruthy();
    expect(popup!.textContent).toContain('TJV AEROP CUCUTA 2');
    expect(popup!.textContent).toContain('CECO 4111326');
    expect(popup!.textContent).toContain('Yeferson Alejandro Acosta Millan');
    expect(popup!.textContent).toContain('Walter Tolosa');

    const resultCard = host.querySelector<HTMLElement>('.result-sheet');
    expect(resultCard).toBeTruthy();
    expect(resultCard!.classList.contains('jv-result-highlight')).toBe(true);
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });

    const viewReportButton = Array.from(popup!.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Ver reporte abajo'),
    );
    expect(viewReportButton).toBeTruthy();
    viewReportButton!.click();
    fixture.detectChanges();

    expect(host.querySelector('.jv-success-card')).toBeNull();
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(2);
  });

  it('auto-dismisses the checkmark popup after timeout', async () => {
    vi.useFakeTimers();
    HTMLElement.prototype.scrollIntoView = vi.fn();

    const gemini = TestBed.inject(GeminiAudioService);
    vi.spyOn(gemini, 'analyzeAudio').mockResolvedValue({ report: mockReport, warning: null });

    const userSession = TestBed.inject(UserSessionService);
    userSession.selectUser({ nombre: 'Yeferson Alejandro Acosta Millan', cargo: 'Supervisor' });

    const fixture = TestBed.createComponent(AudioAnalyzerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const fileInput = host.querySelector<HTMLInputElement>('input[type="file"]');
    const audioFile = new File(['mock-audio'], 'visita.mp3', { type: 'audio/mp3' });
    Object.defineProperty(fileInput!, 'files', { value: [audioFile], configurable: true });
    fileInput!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    host.querySelector<HTMLButtonElement>('button.send-btn')!.click();
    await vi.advanceTimersByTimeAsync(120);
    fixture.detectChanges();
    expect(host.querySelector('.jv-success-card')).toBeTruthy();

    await vi.advanceTimersByTimeAsync(2600);
    fixture.detectChanges();
    expect(host.querySelector('.jv-success-card')).toBeNull();
  });
});
