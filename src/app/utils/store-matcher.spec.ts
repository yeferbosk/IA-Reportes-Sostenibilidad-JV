/**
 * @fileoverview Suite de pruebas para `store-matcher.ts`:
 * lectura de `Supervisores`, emparejamiento difuso Tienda -> Supervisor, mapeo de `Registro`
 * (tolerando la columna `TRANCRIPCION`) y extracción de Spreadsheet ID desde URLs.
 */
import {
  extractSpreadsheetId,
  lookupSupervisorInDirectory,
  mapRowsToRegistroReports,
  mapRowsToStoreSupervisors,
  parseCsvMatrix,
} from './store-matcher';

describe('store-matcher', () => {
  const sampleCsv = `TIENDA,SUPERVISOR
"TJV MARRIOT","Yeferson Acosta"
"TVJ PUENTE AEREO","Diana Pinzon"
"TVJ 1959","Victor Ortiz"
"TVJ FLORESTA","Javier Meza"
`;

  it('parses CSV rows from Supervisores tab', () => {
    const matrix = parseCsvMatrix(sampleCsv);
    const entries = mapRowsToStoreSupervisors(matrix);
    expect(entries.length).toBe(4);
    expect(entries[0].tienda).toBe('TJV MARRIOT');
    expect(entries[0].supervisor).toBe('Yeferson Acosta');
  });

  it('resolves TJV/TVJ stores with natural speech variations and typos', () => {
    const entries = mapRowsToStoreSupervisors(parseCsvMatrix(sampleCsv));

    const marriott = lookupSupervisorInDirectory('Tienda Juan Valdez Marriott', entries, true);
    expect(marriott.status).toBe('matched');
    expect(marriott.matchedSheetStoreName).toBe('TJV MARRIOT');
    expect(marriott.supervisorTienda).toBe('Yeferson Acosta');

    const puenteAereo = lookupSupervisorInDirectory('Puente Aéreo', entries, true);
    expect(puenteAereo.status).toBe('matched');
    expect(puenteAereo.matchedSheetStoreName).toBe('TVJ PUENTE AEREO');
    expect(puenteAereo.supervisorTienda).toBe('Diana Pinzon');

    const tienda1959 = lookupSupervisorInDirectory('la 1959', entries, true);
    expect(tienda1959.status).toBe('matched');
    expect(tienda1959.matchedSheetStoreName).toBe('TVJ 1959');
    expect(tienda1959.supervisorTienda).toBe('Victor Ortiz');

    const floresta = lookupSupervisorInDirectory('Floresta', entries, true);
    expect(floresta.status).toBe('matched');
    expect(floresta.matchedSheetStoreName).toBe('TVJ FLORESTA');
    expect(floresta.supervisorTienda).toBe('Javier Meza');
  });

  it('returns no-store when no store was mentioned', () => {
    const entries = mapRowsToStoreSupervisors(parseCsvMatrix(sampleCsv));
    const res = lookupSupervisorInDirectory('Sin tienda mencionada', entries, true);
    expect(res.status).toBe('no-store');
  });

  it('maps Registro sheet rows including TRANCRIPCION header typo', () => {
    const rows = [
      [
        'ID',
        'FECHA',
        'TRANCRIPCION',
        'RESUMEN DE LA TRANSCRIPCION',
        'SIGUIENTES PASOS',
        'TIENDA',
        'SUPERVISOR TIENDA',
      ],
      [
        'JV-SOST-20261210-001',
        '2026/12/10:08:15:00',
        'Hola desde TJV Marriot...',
        'Resumen de prueba',
        '1. Revisar contenedor\n2. Enviar bolsas',
        'TJV MARRIOT',
        'Yeferson Acosta',
      ],
    ];

    const reports = mapRowsToRegistroReports(rows);
    expect(reports.length).toBe(1);
    expect(reports[0].id).toBe('JV-SOST-20261210-001');
    expect(reports[0].fecha).toBe('2026/12/10:08:15:00');
    expect(reports[0].transcripcion).toBe('Hola desde TJV Marriot...');
    expect(reports[0].siguientesPasos).toEqual(['Revisar contenedor', 'Enviar bolsas']);
    expect(reports[0].tienda).toBe('TJV MARRIOT');
    expect(reports[0].supervisorTienda).toBe('Yeferson Acosta');
    expect(reports[0].sheetsSyncStatus).toBe('synced');
  });

  it('extracts Spreadsheet ID from full Google Sheets URL', () => {
    expect(
      extractSpreadsheetId(
        'https://docs.google.com/spreadsheets/d/1eOIR8vvEu6YZegCdzRTxxAUEt95-GPidWNFIXMVg630/edit?gid=0#gid=0',
      ),
    ).toBe('1eOIR8vvEu6YZegCdzRTxxAUEt95-GPidWNFIXMVg630');
  });
});
