/**
 * @fileoverview Suite de pruebas unitarias para `formatters.ts`:
 * formato de fecha Procafecol, generación secuencial de IDs y normalización de tienda vacía.
 */
import {
  formatFechaProcafecol,
  generateReportId,
  normalizeMentionedStore,
} from './formatters';
import { SustainabilityReport } from '../models/sustainability.models';

describe('formatters', () => {
  it('formats date strictly as AAAA/MM/DD:HH:MM:SS', () => {
    const date = new Date(2026, 2, 5, 9, 4, 7); // 2026-03-05 09:04:07
    expect(formatFechaProcafecol(date)).toBe('2026/03/05:09:04:07');
  });

  it('generates sequential daily report IDs', () => {
    const date = new Date(2026, 11, 10, 14, 0, 0);
    const existing = [
      { id: 'JV-SOST-20261210-001' } as SustainabilityReport,
      { id: 'JV-SOST-20261210-003' } as SustainabilityReport,
    ];
    expect(generateReportId(date, existing)).toBe('JV-SOST-20261210-004');
  });

  it('normalizes missing or empty stores to "Sin tienda mencionada"', () => {
    expect(normalizeMentionedStore('')).toBe('Sin tienda mencionada');
    expect(normalizeMentionedStore('sin tineda mencionada')).toBe('Sin tienda mencionada');
    expect(normalizeMentionedStore('No se mencionó ninguna')).toBe('Sin tienda mencionada');
    expect(normalizeMentionedStore('null')).toBe('Sin tienda mencionada');
    expect(normalizeMentionedStore('Parque de la 93')).toBe('Parque de la 93');
  });
});
