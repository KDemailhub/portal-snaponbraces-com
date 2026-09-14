/**
 * BulkLoadCard — load edited sheets back in, after a dry run the admin approves.
 *
 * Sits under the spreadsheet export on Admin → Backup & Restore. Takes the
 * export ZIP or single CSVs, shows per sheet what would be created, updated and
 * skipped (with reasons), and only writes after the admin presses apply.
 */
import { useMemo, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Upload, Loader2, AlertTriangle, CheckCircle2, FileUp } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';
import { planLoad, applyLoad, LOADABLE_SHEETS, type LoadPlan, type SheetResult } from '@/lib/bulk-load';

export default function BulkLoadCard() {
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [plan, setPlan] = useState<LoadPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [results, setResults] = useState<SheetResult[] | null>(null);

  const totals = useMemo(() => {
    const s = plan?.sheets ?? [];
    return {
      create: s.reduce((n, x) => n + x.creates.length, 0),
      update: s.reduce((n, x) => n + x.updates.length, 0),
      skip: s.reduce((n, x) => n + x.skipped.length, 0),
      broken: s.filter((x) => x.error).length,
    };
  }, [plan]);

  const pick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setChecking(true);
    setPlan(null);
    setResults(null);
    setPlanError(null);
    try {
      const built = await planLoad(Array.from(files));
      if (built.sheets.length === 0) {
        setPlanError('None of the chosen files match a sheet that can be loaded back. Use the CSVs from the spreadsheet export — the README lists which ones can be loaded.');
      }
      setPlan(built);
    } catch (e) {
      setPlanError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    try {
      const res = await applyLoad(plan);
      setResults(res);
      const created = res.reduce((n, r) => n + r.created, 0);
      const updated = res.reduce((n, r) => n + r.updated, 0);
      const failed = res.reduce((n, r) => n + r.failed.length, 0);
      if (user?.id) {
        await logAction({
          action: 'bulk_load_sheets',
          target_type: 'admin',
          target_id: user.id,
          target_name: 'Bulk load (CSV sheets)',
          user_id: user.id,
          user_name: user.email ?? 'admin',
          details: `${res.length} sheets · ${created} created · ${updated} updated · ${failed} failed`,
        });
      }
      if (failed > 0) toast.warning(`${created} created, ${updated} updated, ${failed} row(s) refused`);
      else toast.success(`${created} created, ${updated} updated`);
      setPlan(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The load could not be completed');
    } finally {
      setApplying(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Upload className="w-4 h-4" /> Bulk load (edited sheets)
        </CardTitle>
        <CardDescription>
          Load edited spreadsheets back in: catalogue and presets, inventory, fee schedules and terms,
          records, organisations, projects, and people with their roles, attachments and Circles
          ({LOADABLE_SHEETS.length} sheets). A row with an existing <code>id</code> is updated, a row with a
          blank <code>id</code> is created, and nothing is ever deleted. Money and clinical history is
          export-only — restore that from the backup ZIP.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.zip"
            multiple
            className="hidden"
            onChange={(e) => { void pick(e.target.files); e.target.value = ''; }}
          />
          <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={checking || applying}>
            {checking ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileUp className="w-4 h-4 mr-2" />}
            Choose ZIP or CSV files
          </Button>
          {plan && (
            <Button onClick={() => void apply()} disabled={applying || (totals.create === 0 && totals.update === 0)}>
              {applying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Apply {totals.create + totals.update} change(s)
            </Button>
          )}
        </div>

        {planError && (
          <div className="text-sm text-destructive flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> <span>{planError}</span>
          </div>
        )}

        {plan && plan.sheets.length > 0 && !results && (
          <div className="space-y-3">
            <div className="text-sm text-muted-foreground">
              Nothing has been written yet. {totals.create} to create, {totals.update} to update,
              {' '}{totals.skip} row(s) that cannot be placed
              {totals.broken > 0 ? `, ${totals.broken} sheet(s) unusable` : ''}.
            </div>
            <Separator />
            {plan.sheets.map((s) => (
              <div key={s.table} className="text-sm space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{s.label}</span>
                  {s.error ? (
                    <Badge variant="destructive">Unusable</Badge>
                  ) : (
                    <>
                      <Badge variant="secondary">{s.creates.length} new</Badge>
                      <Badge variant="secondary">{s.updates.length} updated</Badge>
                      {s.skipped.length > 0 && <Badge variant="outline">{s.skipped.length} skipped</Badge>}
                    </>
                  )}
                </div>
                {s.error && <div className="text-destructive">{s.error}</div>}
                {s.unknownColumns.length > 0 && (
                  <div className="text-muted-foreground">
                    Columns ignored (not part of this data): {s.unknownColumns.join(', ')}
                  </div>
                )}
                {s.skipped.slice(0, 8).map((issue) => (
                  <div key={issue.line} className="text-muted-foreground">Row {issue.line}: {issue.reason}</div>
                ))}
                {s.skipped.length > 8 && (
                  <div className="text-muted-foreground">…and {s.skipped.length - 8} more skipped row(s).</div>
                )}
              </div>
            ))}
            {plan.ignoredFiles.length > 0 && (
              <div className="text-xs text-muted-foreground">
                Files left out (not loadable sheets): {plan.ignoredFiles.slice(0, 10).join(', ')}
                {plan.ignoredFiles.length > 10 ? ` +${plan.ignoredFiles.length - 10} more` : ''}
              </div>
            )}
          </div>
        )}

        {results && (
          <div className="space-y-2 text-sm">
            <div className="font-medium">Done</div>
            {results.map((r) => (
              <div key={r.table} className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span>{r.label}</span>
                  <Badge variant="secondary">{r.created} created</Badge>
                  <Badge variant="secondary">{r.updated} updated</Badge>
                  {r.failed.length > 0 && <Badge variant="destructive">{r.failed.length} refused</Badge>}
                </div>
                {r.failed.slice(0, 5).map((f) => (
                  <div key={f.line} className="text-destructive">Row {f.line}: {f.reason}</div>
                ))}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
