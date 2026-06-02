/**
 * Tooth-charting barrel — single import point for every tooth/IPR diagram.
 *
 * Use-case map (so we stop reinventing pickers):
 *  - ToothChartSelector ........ Universal multi-select on a generic chart.
 *                                Default for case submission / quick capture.
 *  - PalmerArchDiagram ......... Read-only Palmer-notation arch view.
 *                                Use in summaries, PDFs, share views.
 *  - PalmerToothGrid ........... Compact 4×8 grid for dense data overlays
 *                                (status colours, mobility scores, etc.).
 *  - PalmerToothPicker ......... Interactive single/multi-tooth selector
 *                                inside Palmer notation. Use in clinical forms.
 *  - IPRQuadrantDiagram ........ Inter-proximal-reduction picker grouped by
 *                                quadrant. Use in aligner/IPR planning.
 *  - LinearIPRDiagram .......... Strip-style IPR overview, used in
 *                                phase summaries and printed plans.
 */
export { default as ToothChartSelector } from '@/components/ToothChartSelector';
export { default as PalmerArchDiagram } from '@/components/clinical/PalmerArchDiagram';
export { default as PalmerToothGrid } from '@/components/clinical/PalmerToothGrid';
export { default as PalmerToothPicker } from '@/components/clinical/PalmerToothPicker';
export { default as IPRQuadrantDiagram } from '@/components/clinical/IPRQuadrantDiagram';
export { default as LinearIPRDiagram } from '@/components/clinical/LinearIPRDiagram';
export { default as ClinicalToothChart } from '@/components/clinical/ClinicalToothChart';
export type { ClinicalChartTab } from '@/components/clinical/ClinicalToothChart';
