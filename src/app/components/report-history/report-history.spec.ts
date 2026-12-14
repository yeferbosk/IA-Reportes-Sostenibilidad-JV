/**
 * @fileoverview Pruebas unitarias de `ReportHistoryComponent`:
 * verifica que al hacer clic en un reporte del historial se abra la ventana emergente
 * con el detalle completo sin redirigir a otra vista y que se pueda cerrar limpiamente.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ReportHistoryService } from '../../services/report-history.service';
import { SheetsService } from '../../services/sheets.service';
import { ReportHistoryComponent } from './report-history';

describe('ReportHistoryComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [ReportHistoryComponent],
      providers: [provideHttpClient()],
    }).compileComponents();
  });

  it('opens a popup modal with full store metadata when clicking a report card', async () => {
    const sheets = TestBed.inject(SheetsService);
    const history = TestBed.inject(ReportHistoryService);

    sheets.importLocalCsv(
      'TIENDA,SUPERVISOR,CIUDAD,CORREO,GERENTE,OPERADOR\n' +
        'CINECO MOLINOS MEDELLIN,Erick Gutierrez,Medellín,mmolinos@cinecolombia.com,Diego Muñoz,Cine Colombia\n',
      'test.csv',
    );
    const created = await history.createDemoReport(true);

    const fixture = TestBed.createComponent(ReportHistoryComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.modal-panel')).toBeNull();

    const card = host.querySelector<HTMLElement>('.report-row');
    expect(card).toBeTruthy();
    card!.click();
    fixture.detectChanges();

    const modal = host.querySelector<HTMLElement>('.modal-panel');
    expect(modal).toBeTruthy();
    expect(modal!.textContent).toContain(created.id);
    expect(modal!.textContent).toContain('CINECO MOLINOS MEDELLIN');
    expect(modal!.textContent).toContain('Erick Gutierrez');
    expect(modal!.textContent).toContain('Medellín');
    expect(modal!.textContent).toContain('Cine Colombia');
    expect(modal!.textContent).toContain('Diego Muñoz');
    expect(modal!.textContent).toContain('mmolinos@cinecolombia.com');

    const closeBtn = modal!.querySelector<HTMLButtonElement>('button[aria-label="Cerrar ventana emergente"]');
    expect(closeBtn).toBeTruthy();
    closeBtn!.click();
    fixture.detectChanges();

    expect(host.querySelector('.modal-panel')).toBeNull();
  });
});
