/**
 * @fileoverview Pruebas unitarias de `ReportHistoryComponent`:
 * verifica que al hacer clic en un reporte del historial se abra la ventana emergente
 * con el detalle completo sin redirigir a otra vista y que se pueda cerrar limpiamente.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ReportHistoryService } from '../../services/report-history.service';
import { SheetsService } from '../../services/sheets.service';
import { UserSessionService } from '../../services/user-session.service';
import { ReportHistoryComponent } from './report-history';

describe('ReportHistoryComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [ReportHistoryComponent],
      providers: [provideHttpClient()],
    }).compileComponents();
  });

  it('opens a popup modal with full 15-col metadata and active user when clicking a report card', async () => {
    const sheets = TestBed.inject(SheetsService);
    const history = TestBed.inject(ReportHistoryService);
    const session = TestBed.inject(UserSessionService);

    session.selectUser({ nombre: 'Yeferson Alejandro Acosta Millan', cargo: 'Supervisor' });

    sheets.importLocalCsv(
      'CECO,TIENDA,CIUDAD,Regional,SEGMENTO,FORMATO ICG,SUPERVISOR,GERENTE,CORREO,OPERADOR\n' +
        '4122001,CINECO MOLINOS MEDELLIN,Medellín,Antioquia/ Santander,ENTRETENIMIENTO,BARRA,Erick Gutierrez,Diego Muñoz,mmolinos@cinecolombia.com,Cine Colombia\n',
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
    expect(modal!.textContent).not.toContain('Copiar JSON');
    expect(modal!.textContent).toContain(created.id);
    expect(modal!.textContent).toContain('CINECO MOLINOS MEDELLIN');
    expect(modal!.textContent).toContain('Yeferson Alejandro Acosta Millan');
    expect(modal!.textContent).toContain('4122001');
    expect(modal!.textContent).toContain('Antioquia/ Santander');
    expect(modal!.textContent).toContain('ENTRETENIMIENTO');
    expect(modal!.textContent).toContain('BARRA');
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
