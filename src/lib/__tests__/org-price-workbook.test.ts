import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildOrgPriceWorkbook } from '../org-price-workbook';
const context = { orgId: 'clinic-a', currency: 'TZS', rate: 2700, rateSource: 'Workspace fallback rate', exportedAt: '18/10/2026 11:25' };
const presets = [{ id: 'p1', code: 'P1', name: 'Procedure', type: 'procedure', unit_price: 150, applicable_modules: [] }];
describe('organisation price workbook', () => {
  it('binds every row to the selected organisation', () => {
    const wb = buildOrgPriceWorkbook(context, presets, []);
    expect(wb.Sheets.Organisation.B2.v).toBe('clinic-a');
    expect(wb.Sheets['Service prices'].A2.v).toBe('clinic-a');
  });
  it('exports dynamic standard conversion using a formula', () => {
    const sheet = buildOrgPriceWorkbook(context, presets, []).Sheets['Service prices'];
    expect(sheet.H2.v).toBe(405000);
    expect(sheet.H2.f).toBe('ROUND(G2*Organisation!$B$4,2)');
    expect(sheet.M2.v).toBe(405000);
  });
  it('retains the saved custom currency', () => {
    const sheet = buildOrgPriceWorkbook(context, presets, [{ preset_id: 'p1', unit_price: 8000, currency: 'INR', is_active: true }]).Sheets['Service prices'];
    expect(sheet.M2.v).toBe(8000);
    expect(sheet.N2.v).toBe('INR');
  });
  it('inactive overrides use standard without becoming exclusions', () => {
    const sheet = buildOrgPriceWorkbook(context, presets, [{ preset_id: 'p1', unit_price: 8000, currency: 'INR', is_active: false }]).Sheets['Service prices'];
    expect(sheet.M2.v).toBe(405000);
    expect(sheet.K2.v).toBe(false);
  });
  it('does not fabricate amounts without a rate', () => {
    const sheet = buildOrgPriceWorkbook({ ...context, rate: null }, presets, []).Sheets['Service prices'];
    expect(sheet.H2).toBeUndefined();
    expect(sheet.M2).toBeUndefined();
  });
  it('exports all loaded rows beyond the 200-row screen window', () => {
    const rows = Array.from({ length: 345 }, (_, i) => ({ ...presets[0], id: `p${i}` }));
    const wb = buildOrgPriceWorkbook(context, rows, []);
    const restored = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
    expect(XLSX.utils.sheet_to_json(restored.Sheets['Service prices'])).toHaveLength(345);
  });
});