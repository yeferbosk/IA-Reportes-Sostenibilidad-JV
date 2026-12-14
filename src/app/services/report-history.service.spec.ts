/**
 * @fileoverview Suite de pruebas de integración ligera para `ReportHistoryService`:
 * valida la creación de reportes demo con formato `AAAA/MM/DD:HH:MM:SS`, cruce contra
 * `Supervisores` y manejo del caso canónico `Sin tienda mencionada`.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ReportHistoryService } from './report-history.service';
import { SheetsService } from './sheets.service';

describe('ReportHistoryService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient()],
    });
  });

  it('creates a report with AAAA/MM/DD:HH:MM:SS date and matches supervisor from Supervisores', async () => {
    const sheets = TestBed.inject(SheetsService);
    const history = TestBed.inject(ReportHistoryService);

    sheets.importLocalCsv(
      'TIENDA,SUPERVISOR,CIUDAD,CORREO,GERENTE,OPERADOR\nTJV MARRIOT,Yeferson Acosta,Bogotá,marriott@juanvaldezcafe.com,Diego Muñoz,Propia\n',
      'test.csv',
    );
    const report = await history.createDemoReport(true);

    expect(report.id).toMatch(/^JV-SOST-\d{8}-\d{3}$/);
    expect(report.fecha).toMatch(/^\d{4}\/\d{2}\/\d{2}:\d{2}:\d{2}:\d{2}$/);
    expect(report.tienda).toBe('TJV MARRIOT');
    expect(report.supervisorTienda).toBe('Yeferson Acosta');
    expect(report.ciudad).toBe('Bogotá');
    expect(report.correo).toBe('marriott@juanvaldezcafe.com');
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
