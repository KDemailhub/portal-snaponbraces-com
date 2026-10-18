import * as XLSX from 'xlsx';
import { previewOrgPrice } from './org-price-preview';

export type PriceWorkbookPreset = { id: string; name: string; code: string | null; unit_price: number | null; type: string; applicable_modules: string[] | null };
export type PriceWorkbookOverride = { preset_id: string; unit_price: number; currency: string; is_active: boolean };
export type PriceWorkbookContext = { orgId: string; currency: string; rate: number | null; rateSource: string; exportedAt: string };

/** Review only: neither service entitlements nor frozen billing amounts. */
export function buildOrgPriceWorkbook(context: PriceWorkbookContext, presets: PriceWorkbookPreset[], overrides: PriceWorkbookOverride[]) {
  const workbook = XLSX.utils.book_new();
  const metadata = XLSX.utils.aoa_to_sheet([
    ['Organisation price review', 'Value'],
    ['Organisation ID', context.orgId], ['Display currency', context.currency],
    ['USD exchange rate', context.rate], ['Exchange rate source', context.rateSource],
    ['Exported at (UTC)', context.exportedAt],
    ['Scope', 'All catalogue rows loaded by the organisation pricing screen; not a service allotment list.'],
    ['Billing', 'Display quotes only. Transactions resolve and freeze FX when saved.'],
    ['Inactive custom prices', 'Use the standard fee; do not mean service excluded.'],
    ['Module tags', 'Blank or legacy tags require classification; no eligibility inferred.'],
    ['Import', 'Review export only. Upload/apply is not enabled yet.'],
  ]);
  metadata['!cols'] = [{ wch: 27 }, { wch: 105 }];
  if (metadata.B4) metadata.B4.z = '0.000000';
  XLSX.utils.book_append_sheet(workbook, metadata, 'Organisation');
  const byId = new Map(overrides.map(row => [row.preset_id, row]));
  const values: (string | number | boolean | null)[][] = [[
    'Organisation ID', 'Service ID', 'Code', 'Name', 'Type', 'Module tags',
    'Standard USD', `Standard ${context.currency}`, 'Custom amount', 'Custom currency',
    'Custom active', 'Price source', 'Effective amount', 'Effective currency',
  ]];
  for (const preset of presets) {
    const custom = byId.get(preset.id);
    const standard = previewOrgPrice(preset.unit_price, null, context.currency, context.rate);
    const effective = previewOrgPrice(preset.unit_price, custom?.is_active ? custom : null, context.currency, context.rate);
    values.push([context.orgId, preset.id, preset.code ?? '', preset.name, preset.type,
      preset.applicable_modules?.join(', ') || 'Unclassified', preset.unit_price,
      standard?.amount ?? null, custom?.unit_price ?? null, custom?.currency ?? '',
      custom?.is_active ?? false, custom?.is_active ? 'Custom' : 'Standard',
      effective?.amount ?? null, effective?.currency ?? context.currency]);
  }
  const sheet = XLSX.utils.aoa_to_sheet(values);
  presets.forEach((preset, index) => {
    const row = index + 2;
    const standard = previewOrgPrice(preset.unit_price, null, context.currency, context.rate);
    if (standard) sheet[`H${row}`] = { t: 'n', f: `ROUND(G${row}*Organisation!$B$4,2)`, v: standard.amount };
    const custom = byId.get(preset.id);
    const effective = previewOrgPrice(preset.unit_price, custom?.is_active ? custom : null, context.currency, context.rate);
    if (effective) sheet[`M${row}`] = { t: 'n', f: `IF(K${row},I${row},H${row})`, v: effective.amount };
    for (const col of ['G', 'H', 'I', 'M']) {
      const cell = sheet[`${col}${row}`];
      if (cell) cell.z = '#,##0.00;(#,##0.00);"-"';
    }
  });
  sheet['!cols'] = [38, 38, 18, 55, 16, 35, 18, 20, 18, 18, 16, 16, 20, 20].map(wch => ({ wch }));
  sheet['!autofilter'] = { ref: `A1:N${values.length}` };
  XLSX.utils.book_append_sheet(workbook, sheet, 'Service prices');
  return workbook;
}

export async function downloadOrgPriceWorkbook(context: PriceWorkbookContext, presets: PriceWorkbookPreset[], overrides: PriceWorkbookOverride[]) {
  XLSX.writeFile(buildOrgPriceWorkbook(context, presets, overrides), `organisation-${context.orgId}-prices.xlsx`);
}