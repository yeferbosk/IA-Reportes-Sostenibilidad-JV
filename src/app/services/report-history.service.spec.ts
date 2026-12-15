/**
 * @fileoverview Suite de pruebas de integración ligera para `ReportHistoryService`:
 * valida la creación de reportes demo con formato `AAAA/MM/DD:HH:MM:SS`, cruce contra
 * `Supervisores` y manejo del caso canónico `Sin tienda mencionada`.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ReportHistoryService } from './report-history.service';
import { SheetsService } from './sheets.service';
import { UserSessionService } from './user-session.service';

describe('ReportHistoryService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient()],
    });
  });

  it('creates a report with AAAA/MM/DD:HH:MM:SS date, 10-col Supervisores metadata, and active user', async () => {
    const sheets = TestBed.inject(SheetsService);
    const history = TestBed.inject(ReportHistoryService);
    const session = TestBed.inject(UserSessionService);

    session.selectUser({ nombre: 'Diana Camila Pinzon', cargo: 'Practicante' });

    sheets.importLocalCsv(
      'CECO,TIENDA,CIUDAD,Regional,SEGMENTO,FORMATO ICG,SUPERVISOR,GERENTE,CORREO,OPERADOR\n' +
        '4111326,TJV AEROP CUCUTA 2,Cúcuta,Antioquia/ Santander,AEROPUERTO Y TERMINAL,BARRA,Walter Tolosa,Diego Muñoz,aeropuertocucuta2.jv@juanvaldezcafe.com,Propia\n',
      'test.csv',
    );
    const report = await history.createDemoReport(true);

    expect(report.id).toMatch(/^JV-SOST-\d{8}-\d{3}$/);
    expect(report.fecha).toMatch(/^\d{4}\/\d{2}\/\d{2}:\d{2}:\d{2}:\d{2}$/);
    expect(report.tienda).toBe('TJV AEROP CUCUTA 2');
    expect(report.reportadoPor).toBe('Diana Camila Pinzon');
    expect(report.reportadoPorCargo).toBe('Practicante');
    expect(report.ceco).toBe('4111326');
    expect(report.ciudad).toBe('Cúcuta');
    expect(report.regional).toBe('Antioquia/ Santander');
    expect(report.segmento).toBe('AEROPUERTO Y TERMINAL');
    expect(report.formato).toBe('BARRA');
    expect(report.supervisorTienda).toBe('Walter Tolosa');
    expect(report.correo).toBe('aeropuertocucuta2.jv@juanvaldezcafe.com');
    expect(report.gerente).toBe('Diego Muñoz');
    expect(report.operador).toBe('Propia');
    expect(report.supervisorMatchStatus).toBe('matched');
    expect(report.siguientesPasos.length).toBeGreaterThan(0);
    expect(report.transcripcion.length).toBeGreaterThan(0);
    expect(report.resumen.length).toBeGreaterThan(0);
  });

  it('marks report with "Sin tienda mencionada" when no store is mentioned', async () => {
    const history = TestBed.inject(ReportHistoryService);
    const report = await history.createDemoReport(false);

    expect(report.tienda).toBe('Sin tienda mencionada');
    expect(report.supervisorMatchStatus).toBe('no-store');
  });
});
