/**
 * CephMeasurements — computed parameter table with norm banding, the clinic
 * norms editor and the copyable summary. Values arrive already computed; this
 * component only presents them and hands norm edits back to the parent.
 */
import {
  NORM_SECTIONS, bandOf, interpretation, resolveRow, packMeta,
  type Band, type CustomNorms,
} from '@/lib/ceph/norms';
import type { Measurements } from '@/lib/ceph/measure';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';

const bandClass: Record<Band, string> = {
  low: 'text-amber-600 dark:text-amber-400',
  high: 'text-amber-600 dark:text-amber-400',
  normal: 'text-emerald-600 dark:text-emerald-400',
  none: 'text-muted-foreground',
};

interface Props {
  values: Measurements;
  normPack: string | null;
  calibrated: boolean;
  customNorms?: CustomNorms;
  onCustomNorms?: (next: CustomNorms) => void;
}

export default function CephMeasurements({
  values, normPack, calibrated, customNorms = {}, onCustomNorms,
}: Props) {
  const computed = NORM_SECTIONS.reduce(
    (acc, s) => acc + s.rows.filter((r) => typeof values[r.key] === 'number' && values[r.key] !== null).length,
    0,
  );
  const total = NORM_SECTIONS.reduce((acc, s) => acc + s.rows.length, 0);
  const editing = normPack === 'custom' && !!onCustomNorms;

  const setNorm = (key: string, field: 'lo' | 'hi', raw: string) => {
    if (!onCustomNorms) return;
    const v = raw === '' ? null : Number(raw);
    onCustomNorms({ ...customNorms, [key]: { ...customNorms[key], [field]: v } });
  };

  const copySummary = async () => {
    const lines: string[] = [`Cephalometric summary — norms: ${packMeta(normPack).label}`];
    for (const s of NORM_SECTIONS) {
      const rows = s.rows
        .map((raw) => resolveRow(raw, normPack, customNorms))
        .map((row) => {
          const v = values[row.key];
          const num = typeof v === 'number' && !Number.isNaN(v) ? v : null;
          if (num === null) return null;
          const band = bandOf(num, row.lo, row.hi);
          return `  ${row.name}: ${num.toFixed(row.digits ?? 1)}${row.unit === '°' ? '°' : ` ${row.unit}`} (norm ${row.normTxt}) — ${interpretation(row, band)}`;
        })
        .filter(Boolean) as string[];
      if (rows.length) lines.push('', s.title, ...rows);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success('Summary copied');
    } catch {
      toast.error('Could not copy — your browser blocked clipboard access');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant="secondary">{computed} of {total} parameters computed</Badge>
        {!calibrated && (
          <span>Millimetre parameters stay blank until the film is calibrated.</span>
        )}
        <Button type="button" variant="outline" size="sm" className="h-7 ml-auto" onClick={() => void copySummary()}>
          <Copy className="w-3.5 h-3.5 mr-1" /> Copy summary
        </Button>
      </div>

      {editing && (
        <p className="text-xs text-muted-foreground">
          Clinic norms: type your own low and high limits below. Blank rows fall back to the
          composite default series.
        </p>
      )}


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
                  const row = resolveRow(raw, normPack, customNorms);
                  const v = values[row.key];
                  const num = typeof v === 'number' && !Number.isNaN(v) ? v : null;
                  const band = bandOf(num, row.lo, row.hi);
                  return (
                    <tr key={row.key} className="border-b last:border-0 align-top">
                      <td className="py-1.5 pr-3" title={row.name}>{row.name}</td>
                      <td className="py-1.5 pr-3 text-xs text-muted-foreground">{row.analysis}</td>
                      <td className="py-1.5 pr-3 text-xs text-muted-foreground">
                        {editing ? (
                          <span className="flex items-center gap-1">
                            <Input
                              type="number" step="0.1" className="h-6 w-16 text-xs"
                              placeholder={String(raw.lo)}
                              value={customNorms[row.key]?.lo ?? ''}
                              onChange={(e) => setNorm(row.key, 'lo', e.target.value)}
                              aria-label={`${row.name} low limit`}
                            />
                            <span>–</span>
                            <Input
                              type="number" step="0.1" className="h-6 w-16 text-xs"
                              placeholder={String(raw.hi)}
                              value={customNorms[row.key]?.hi ?? ''}
                              onChange={(e) => setNorm(row.key, 'hi', e.target.value)}
                              aria-label={`${row.name} high limit`}
                            />
                          </span>
                        ) : (
                          <>
                            {row.normTxt} {row.unit}
                            {row.adjusted && <Badge variant="outline" className="ml-1 text-[10px] px-1 py-0">pack</Badge>}
                          </>
                        )}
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
