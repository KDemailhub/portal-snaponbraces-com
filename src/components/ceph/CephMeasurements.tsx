/**
 * CephMeasurements — computed parameter table with norm banding.
 * Values arrive already computed; this component only presents them.
 */
import { NORM_SECTIONS, bandOf, interpretation, resolveRow, type Band } from '@/lib/ceph/norms';
import type { Measurements } from '@/lib/ceph/measure';
import { Badge } from '@/components/ui/badge';

const bandClass: Record<Band, string> = {
  low: 'text-amber-600 dark:text-amber-400',
  high: 'text-amber-600 dark:text-amber-400',
  normal: 'text-emerald-600 dark:text-emerald-400',
  none: 'text-muted-foreground',
};

export default function CephMeasurements({
  values, normPack, calibrated,
}: { values: Measurements; normPack: string | null; calibrated: boolean }) {
  const computed = NORM_SECTIONS.reduce(
    (acc, s) => acc + s.rows.filter((r) => typeof values[r.key] === 'number' && values[r.key] !== null).length,
    0,
  );
  const total = NORM_SECTIONS.reduce((acc, s) => acc + s.rows.length, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant="secondary">{computed} of {total} parameters computed</Badge>
        {!calibrated && (
          <span>Millimetre parameters stay blank until the film is calibrated.</span>
        )}
      </div>

      {NORM_SECTIONS.map((section) => (
        <div key={section.title} className="space-y-2">
          <h3 className="text-sm font-semibold">{section.title}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b">
                  <th className="py-1.5 pr-3 font-medium">Parameter</th>
                  <th className="py-1.5 pr-3 font-medium">Method</th>
                  <th className="py-1.5 pr-3 font-medium">Norm</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Value</th>
                  <th className="py-1.5 font-medium">Reading</th>
                </tr>
              </thead>
              <tbody>
                {section.rows.map((raw) => {
                  const row = resolveRow(raw, normPack);
                  const v = values[row.key];
                  const num = typeof v === 'number' && !Number.isNaN(v) ? v : null;
                  const band = bandOf(num, row.lo, row.hi);
                  return (
                    <tr key={row.key} className="border-b last:border-0 align-top">
                      <td className="py-1.5 pr-3">{row.name}</td>
                      <td className="py-1.5 pr-3 text-xs text-muted-foreground">{row.analysis}</td>
                      <td className="py-1.5 pr-3 text-xs text-muted-foreground">
                        {row.normTxt} {row.unit}
                        {row.adjusted && <Badge variant="outline" className="ml-1 text-[10px] px-1 py-0">pack</Badge>}
                      </td>
                      <td className={`py-1.5 pr-3 text-right font-mono tabular-nums ${bandClass[band]}`}>
                        {num === null ? '—' : `${num.toFixed(row.digits ?? 1)}${row.unit === '°' ? '°' : ''}`}
                      </td>
                      <td className="py-1.5 text-xs text-muted-foreground">{interpretation(row, band)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <p className="text-xs text-muted-foreground">
        For clinical support only. Norms vary with age, sex, growth stage, ethnicity and
        radiographic technique; landmark identification error of ±0.5–2 mm is expected.
        Values are shown to 0.1 for arithmetic transparency, not to imply that precision.
      </p>
    </div>
  );
}
