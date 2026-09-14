/**
 * SpreadsheetExportCard — CSV + Excel export of every dataset in one ZIP.
 *
 * Sits beside the JSON backup card. The JSON ZIP is the restore path; this one
 * is the readable/editable copy: one CSV per dataset, one combined workbook,
 * and a README naming every file with its row count and the date.
 */
import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { FileSpreadsheet, Loader2, Download, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';
import { SHEETS, buildSpreadsheetExport, type ExportRunReport } from '@/lib/spreadsheet-export';

export default function SpreadsheetExportCard() {
  const { user } = useAuth();
  const [running, setRunning] = useState(false);
  const [pct, setPct] = useState(0);
  const [label, setLabel] = useState<string | null>(null);
  const [report, setReport] = useState<ExportRunReport | null>(null);

  const importableCount = useMemo(() => SHEETS.filter((s) => s.importable).length, []);

  const run = async () => {
    setRunning(true);
    setPct(0);
    setReport(null);
    try {
      const { blob, report: rep } = await buildSpreadsheetExport(SHEETS, (p) => {
        setPct(Math.round((p.done / p.total) * 100));
        setLabel(p.label);
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = rep.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 200);
      setReport(rep);

      const rows = rep.datasets.reduce((s, d) => s + d.rows, 0);
      const failed = rep.datasets.filter((d) => d.error);
      if (user?.id) {
        await logAction({
          action: 'export_spreadsheets',
          target_type: 'admin',
          target_id: user.id,
          target_name: 'Spreadsheet export (CSV + XLSX)',
          user_id: user.id,
          user_name: user.email ?? 'admin',
          details: `${rep.datasets.length} datasets · ${rows.toLocaleString()} rows · ${(rep.bytes / 1024 / 1024).toFixed(2)} MB${failed.length ? ` · ${failed.length} failed` : ''}`,
          severity: 'critical',
        });
      }
      if (failed.length) {
        toast.warning(`Exported with ${failed.length} dataset${failed.length === 1 ? '' : 's'} unread`, {
          description: failed.map((f) => `${f.label}: ${f.error}`).slice(0, 3).join(' · '),
        });
      } else {
        toast.success(`Spreadsheets ready — ${rows.toLocaleString()} rows`, { description: rep.filename });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setRunning(false);
      setLabel(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4" />
          Spreadsheet export (CSV + Excel)
        </CardTitle>
        <CardDescription>
          One ZIP with a CSV per dataset, a combined <code>workbook.xlsx</code>, and a README naming every
          file, its row count and the date. {importableCount} of {SHEETS.length} datasets can be edited and
          loaded back; money and clinical history is export-only. Run <span className="font-medium">Storage
          backup (files)</span> in the same sitting — the rows here point at those files.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={run} disabled={running} className="gap-2">
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {running ? 'Building…' : `Export ${SHEETS.length} datasets`}
          </Button>
          <Badge variant="outline">Passwords are never exported</Badge>
        </div>

        {running && (
          <div className="space-y-2">
            <Progress value={pct} />
            <p className="text-xs text-muted-foreground">{label ?? 'Reading…'} · {pct}%</p>
          </div>
        )}

        {report && (
          <div className="rounded-md border">
            <div className="px-3 py-2 text-xs text-muted-foreground border-b">
              {report.filename} · {(report.bytes / 1024 / 1024).toFixed(2)} MB
            </div>
            <div className="max-h-72 overflow-auto divide-y">
              {report.datasets.map((d) => (
                <div key={d.table} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                  <span className="flex-1 truncate">{d.label}</span>
                  {d.importable && <Badge variant="secondary" className="text-[10px]">loadable</Badge>}
                  {d.error ? (
                    <span className="flex items-center gap-1 text-destructive">
                      <AlertTriangle className="h-3 w-3" /> {d.error}
                    </span>
                  ) : (
                    <span className="tabular-nums text-muted-foreground">{d.rows.toLocaleString()} rows</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
