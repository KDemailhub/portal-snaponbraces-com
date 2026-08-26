/**
 * Report builder — one self-contained HTML document for a ceph analysis.
 *
 * Pure string building. The document is what gets stored as an immutable asset
 * and rendered by the existing plan `cephalometric` section, so a published
 * report never re-derives itself from a draft that has since moved on.
 */
import { NORM_SECTIONS, bandOf, interpretation, packMeta, resolveRow, type CustomNorms } from './norms';
import type { Measurements } from './measure';
import { movementSummary, regionMoved, type Region, type VtoState } from './vto';
import { GROWTH_STAGES, growthSummary, type GrowthState } from './growth';

export interface ReportInput {
  title: string;
  patientName: string;
  /** project identity shown in the report header (label, age, sex, doctor, clinic) */
  demographics?: { label: string; value: string }[];
  createdAt: Date;
  normPack: string | null;
  customNorms: CustomNorms;
  measurements: Measurements;
  /** predicted metrics after VTO + growth, when a plan exists */
  predicted?: Measurements | null;
  /** metrics with growth applied and no treatment — the do-nothing trajectory */
  growthOnly?: Measurements | null;
  vto?: VtoState | null;
  growth?: GrowthState | null;
  warnings?: string[];
  /** facial photograph, when one is fitted to the film */
  photo?: {
    fitted: boolean;
    rmsMm: number | null;
    scale: number;
    rotationDeg: number;
    anchors: number;
    pointsPlotted: number;
    analysis: { name: string; value: number | null; norm: string; unit: string }[];
    morph: { on: boolean; amount: number; masked: boolean; sigma: number; depth: number } | null;
  } | null;
  scenarios?: { name: string; summary: string }[];
  calibrationMm?: number | null;
  mmPerPx?: number | null;
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const fmt = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined || Number.isNaN(v) ? '—' : v.toFixed(digits);

export function buildReportHtml(i: ReportInput): string {
  const pack = packMeta(i.normPack);
  const rows: string[] = [];

  for (const sec of NORM_SECTIONS) {
    rows.push(`<tr class="sec"><td colspan="6">${esc(sec.title)}</td></tr>`);
    for (const raw of sec.rows) {
      const row = resolveRow(raw, i.normPack, i.customNorms);
      const val = i.measurements[row.key] as number | null | undefined;
      const band = bandOf(val, row.lo, row.hi);
      const pred = i.predicted ? (i.predicted[row.key] as number | null | undefined) : undefined;
      const digits = row.digits ?? 1;
      rows.push(
        `<tr class="b-${band}">`
        + `<td>${esc(row.name)}${row.adjusted ? ' <span class="adj">pack</span>' : ''}</td>`
        + `<td class="n">${fmt(val, digits)}${esc(row.unit)}</td>`
        + (i.predicted ? `<td class="n pred">${fmt(pred, digits)}${esc(row.unit)}</td>` : '')
        + `<td class="n">${esc(row.normTxt)}</td>`
        + `<td>${esc(row.analysis)}</td>`
        + `<td>${esc(band === 'none' ? 'Not computable from the placed landmarks' : interpretation(row, band))}</td>`
        + `</tr>`,
      );
    }
  }

  const moved: Region[] = (i.vto?.regions || []).filter(regionMoved);
  const movesHtml = moved.length
    ? `<table class="t"><thead><tr><th>Segment</th><th>Movement</th></tr></thead><tbody>${
      moved.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(movementSummary(r))}</td></tr>`).join('')
    }</tbody></table>`
    : '<p class="sub">No hard-tissue movement is planned in this analysis.</p>';

  const growthHtml = i.growth?.on
    ? `<p class="sub">Growth increment: ${esc(growthSummary(i.growth, (i.measurements.FMA as number) ?? null))} Stage: ${esc(GROWTH_STAGES[i.growth.stage].label)}.
       The model translates each structure rigidly, so mandibular plane angle does not change and Co–Gn grows only by translation away from a fixed condyle. ANB, face height and the maxillo-mandibular difference are the values this model is entitled to produce.</p>`
    : '';

  /* growth alone versus growth plus treatment: only the parameters that differ */
  const growthOnlyHtml = (() => {
    if (!i.growthOnly || !i.predicted) return '';
    const out: string[] = [];
    for (const sec of NORM_SECTIONS) {
      for (const raw of sec.rows) {
        const row = resolveRow(raw, i.normPack, i.customNorms);
        const g = i.growthOnly[row.key] as number | null | undefined;
        const t = i.predicted[row.key] as number | null | undefined;
        const v = i.measurements[row.key] as number | null | undefined;
        if (typeof g !== 'number' || typeof t !== 'number') continue;
        if (Math.abs(g - t) < 0.1) continue;
        const d = row.digits ?? 1;
        out.push(
          `<tr><td>${esc(row.name)}</td>`
          + `<td class="n">${fmt(v, d)}${esc(row.unit)}</td>`
          + `<td class="n">${fmt(g, d)}${esc(row.unit)}</td>`
          + `<td class="n pred">${fmt(t, d)}${esc(row.unit)}</td>`
          + `<td class="n">${(t - g >= 0 ? '+' : '')}${fmt(t - g, d)}${esc(row.unit)}</td></tr>`,
        );
      }
    }
    if (!out.length) return '';
    return `<h2>Growth alone versus growth with treatment</h2>
<p class="sub">What the untreated trajectory produces on its own, and what the planned movement adds to it. Only parameters where the two differ are listed.</p>
<table class="t"><thead><tr><th>Parameter</th><th class="n">Now</th><th class="n">Growth alone</th><th class="n">With treatment</th><th class="n">Treatment effect</th></tr></thead><tbody>${out.join('')}</tbody></table>`;
  })();

  const photoHtml = (() => {
    const p = i.photo;
    if (!p) return '';
    const fit = p.fitted
      ? `Superimposed on the film with a residual of ${p.rmsMm === null ? 'unknown magnitude (film uncalibrated)' : `${p.rmsMm.toFixed(1)} mm`} over ${p.anchors} anchor(s), at ×${p.scale.toFixed(3)} scale and ${p.rotationDeg.toFixed(1)}° rotation.`
      : 'Placed by hand; no fit has been solved, so photographic measurements are provisional.';
    const rows2 = p.analysis
      .map((a) => `<tr><td>${esc(a.name)}</td><td class="n">${a.value === null ? '—' : a.value.toFixed(1)}${esc(a.unit === '%' ? ' %' : a.unit)}</td><td class="n">${esc(a.norm)}</td></tr>`)
      .join('');
    const morph = p.morph?.on
      ? `<p class="sub">The photograph shown with this analysis is warped by the same soft-tissue displacement field as the profile prediction, at ${Math.round(p.morph.amount * 100)}% amount with a falloff of ${p.morph.sigma.toFixed(2)} of face height${p.morph.masked ? ` and an anatomical mask ${p.morph.depth.toFixed(2)} deep, confining the change to responding tissue` : ' and no anatomical mask'}. A morph is an illustration of a prediction, not a photograph of an outcome.</p>`
      : '';
    return `<h2>Facial photograph</h2><p class="sub">${esc(fit)} ${p.pointsPlotted} photographic point(s) plotted.</p>${
      rows2 ? `<table class="t"><thead><tr><th>Parameter</th><th class="n">Value</th><th class="n">Norm</th></tr></thead><tbody>${rows2}</tbody></table>` : ''
    }${morph}`;
  })();

  const warnHtml = (i.warnings || []).length
    ? `<div class="warn"><b>Outside the derived range</b><ul>${i.warnings!.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>`
    : '';

  const scenHtml = (i.scenarios || []).length
    ? `<h2>Saved scenarios</h2><table class="t"><thead><tr><th>Scenario</th><th>Plan</th></tr></thead><tbody>${
      i.scenarios!.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.summary)}</td></tr>`).join('')
    }</tbody></table>`
    : '';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(i.title)} — ${esc(i.patientName)}</title>
<style>
 :root{color-scheme:light}
 body{font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:0;padding:24px;color:#111827;background:#fff}
 h1{font-size:20px;margin:0 0 4px} h2{font-size:15px;margin:22px 0 8px;padding-bottom:4px;border-bottom:1px solid #e5e7eb}
 .sub{color:#6b7280;font-size:12px;margin:4px 0}
 table.t{width:100%;border-collapse:collapse;font-size:12px}
 table.t th,table.t td{border-bottom:1px solid #eef2f7;padding:5px 6px;text-align:left;vertical-align:top}
 table.t th{background:#f8fafc;font-weight:600}
 td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
 td.pred{color:#0e7490;font-weight:600}
 tr.sec td{background:#f1f5f9;font-weight:600}
 tr.b-low td.n:first-of-type{color:#1d4ed8} tr.b-high td.n:first-of-type{color:#b91c1c}
 .adj{font-size:10px;color:#6b7280;border:1px solid #e5e7eb;border-radius:3px;padding:0 3px}
 .warn{border:1px solid #f59e0b;background:#fffbeb;padding:10px 12px;border-radius:6px;margin:12px 0;font-size:12px}
 .warn ul{margin:6px 0 0 16px;padding:0}
 footer{margin-top:24px;color:#6b7280;font-size:11px;border-top:1px solid #e5e7eb;padding-top:10px}
</style></head><body>
<h1>${esc(i.title)}</h1>
<p class="sub">${esc(i.patientName)} · ${esc(i.createdAt.toLocaleString('en-GB'))} · norms: ${esc(pack.label)}${
    i.mmPerPx ? ` · calibration ${i.mmPerPx.toFixed(4)} mm/px${i.calibrationMm ? ` from a ${i.calibrationMm} mm reference` : ''}` : ' · uncalibrated (millimetre parameters omitted)'
  }</p>
<h2>Parameters</h2>
<table class="t"><thead><tr>
 <th>Parameter</th><th class="n">Value</th>${i.predicted ? '<th class="n">Predicted</th>' : ''}<th class="n">Norm</th><th>Analysis</th><th>Reading</th>
</tr></thead><tbody>${rows.join('')}</tbody></table>
<h2>Planned movements</h2>
${movesHtml}
${growthHtml}
${growthOnlyHtml}
${photoHtml}
${warnHtml}
${scenHtml}
<footer>
 Hard-tissue segments are rigid transforms of the radiograph; bound soft-tissue landmarks move by the tabulated
 soft-to-hard ratios resolved along the anteroposterior axis of the film, and the silhouette between them is
 interpolated with a monotone cubic so unmoved tissue holds still. Mandibular autorotation is solved geometrically
 about the condyle. Every predicted parameter is recomputed on the simulated landmark set through the same engine as
 the diagnostic values. A VTO is a planning approximation, not a prediction of the individual outcome.
</footer>
</body></html>`;
}
