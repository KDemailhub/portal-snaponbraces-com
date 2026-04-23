/**
 * AdminExports — admin-only "Full Backup" page.
 *
 * Streams every selected dataset from Supabase, packages everything into a
 * single ZIP (one JSON file per table + manifest.json + README.md), and writes
 * an audit_logs row capturing exactly which datasets and how many rows were
 * exported. Asset binaries are NOT downloaded; instead a manifest of file_url
 * entries is included so a separate sync job can mirror storage.
 */
import { useEffect, useMemo, useState } from 'react';
// JSZip is dynamically imported inside runExport() to keep it out of the
// initial AdminExports chunk — users land on the page often, but only run an
// export occasionally.
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Download, Database, ShieldCheck, Loader2, FileArchive } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';

type TableName =
  | 'patients' | 'case_requests' | 'case_request_items' | 'phases'
  | 'treatment_plans' | 'plan_sections' | 'plan_remarks'
  | 'production_jobs' | 'invoices' | 'expenses'
  | 'clinical_findings' | 'clinical_notes' | 'procedure_records'
  | 'appointments' | 'patient_consents' | 'consent_templates'
  | 'aligner_treatments' | 'aligner_changes'
  | 'communications' | 'notifications' | 'tasks'
  | 'inventory_items' | 'inventory_transactions'
  | 'presets' | 'user_roles' | 'user_assignments' | 'profiles'
  | 'audit_logs' | 'edit_history' | 'assets';

interface DatasetSpec {
  table: TableName;
  label: string;
  group: 'Clinical' | 'Cases' | 'Plans' | 'Production' | 'Billing' | 'Admin' | 'Comms' | 'Assets';
}

const DATASETS: DatasetSpec[] = [
  { table: 'patients', label: 'Patients (projects)', group: 'Clinical' },
  { table: 'clinical_findings', label: 'Clinical findings', group: 'Clinical' },
  { table: 'clinical_notes', label: 'Clinical notes', group: 'Clinical' },
  { table: 'procedure_records', label: 'Procedure records', group: 'Clinical' },
  { table: 'appointments', label: 'Appointments', group: 'Clinical' },
  { table: 'patient_consents', label: 'Patient consents', group: 'Clinical' },
  { table: 'consent_templates', label: 'Consent templates', group: 'Clinical' },

  { table: 'case_requests', label: 'Case requests', group: 'Cases' },
  { table: 'case_request_items', label: 'Case request items', group: 'Cases' },

  { table: 'phases', label: 'Phases', group: 'Plans' },
  { table: 'treatment_plans', label: 'Treatment plans', group: 'Plans' },
  { table: 'plan_sections', label: 'Plan sections', group: 'Plans' },
  { table: 'plan_remarks', label: 'Plan remarks', group: 'Plans' },

  { table: 'production_jobs', label: 'Production jobs', group: 'Production' },
  { table: 'aligner_treatments', label: 'Aligner treatments', group: 'Production' },
  { table: 'aligner_changes', label: 'Aligner changes', group: 'Production' },
  { table: 'inventory_items', label: 'Inventory items', group: 'Production' },
  { table: 'inventory_transactions', label: 'Inventory transactions', group: 'Production' },

  { table: 'invoices', label: 'Invoices', group: 'Billing' },
  { table: 'expenses', label: 'Expenses', group: 'Billing' },
  { table: 'presets', label: 'Presets (rate cards)', group: 'Billing' },

  { table: 'profiles', label: 'User profiles', group: 'Admin' },
  { table: 'user_roles', label: 'User roles', group: 'Admin' },
  { table: 'user_assignments', label: 'User assignments', group: 'Admin' },
  { table: 'audit_logs', label: 'Audit logs', group: 'Admin' },
  { table: 'edit_history', label: 'Edit history', group: 'Admin' },

  { table: 'communications', label: 'Communications', group: 'Comms' },
  { table: 'notifications', label: 'Notifications', group: 'Comms' },
  { table: 'tasks', label: 'Tasks', group: 'Comms' },

  { table: 'assets', label: 'Asset records (manifest only)', group: 'Assets' },
];

const PAGE_SIZE = 1000;

async function fetchAll(table: TableName): Promise<unknown[]> {
  const all: unknown[] = [];
  let from = 0;
  // Loop until a short page tells us we're done
  // (Supabase caps at PAGE_SIZE; we use range for true pagination.)
  while (true) {
    const { data, error } = await (supabase.from(table) as any)
      .select('*')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const batch = data ?? [];
    all.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
}

export default function AdminExports() {
  const { user } = useAuth();
  const [selected, setSelected] = useState<Set<TableName>>(() => new Set(DATASETS.map(d => d.table)));
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentLabel, setCurrentLabel] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<{ table: string; rows: number }[] | null>(null);

  useEffect(() => { document.title = 'Admin Exports — Full Backup'; }, []);

  const grouped = useMemo(() => {
    const m = new Map<string, DatasetSpec[]>();
    for (const d of DATASETS) {
      if (!m.has(d.group)) m.set(d.group, []);
      m.get(d.group)!.push(d);
    }
    return [...m.entries()];
  }, []);

  const toggle = (t: TableName) => {
    setSelected(prev => {
      const n = new Set(prev);
      if (n.has(t)) n.delete(t); else n.add(t);
      return n;
    });
  };

  const toggleGroup = (specs: DatasetSpec[]) => {
    const allOn = specs.every(s => selected.has(s.table));
    setSelected(prev => {
      const n = new Set(prev);
      for (const s of specs) { if (allOn) n.delete(s.table); else n.add(s.table); }
      return n;
    });
  };

  const runExport = async () => {
    if (selected.size === 0) {
      toast.message('Select at least one dataset to export.');
      return;
    }
    setRunning(true);
    setProgress(0);
    setLastReport(null);

    const tables = DATASETS.filter(d => selected.has(d.table));
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const report: { table: string; rows: number; bytes: number }[] = [];
    const errors: { table: string; message: string }[] = [];
    const startedAt = new Date();

    try {
      for (let i = 0; i < tables.length; i++) {
        const { table, label } = tables[i];
        setCurrentLabel(label);
        try {
          const rows = await fetchAll(table);
          const json = JSON.stringify(rows, null, 2);
          zip.file(`data/${table}.json`, json);
          report.push({ table, rows: rows.length, bytes: json.length });
        } catch (e) {
          errors.push({ table, message: e instanceof Error ? e.message : String(e) });
        }
        setProgress(Math.round(((i + 1) / tables.length) * 100));
      }

      // Manifest + README
      const manifest = {
        generated_at: startedAt.toISOString(),
        generated_by: user?.email ?? user?.id ?? 'unknown',
        application: 'snaponbraces clinical OS',
        format_version: '1.0',
        datasets: report,
        errors,
        notes: 'Asset binaries are not included. The "assets" table contains file_url paths into the case-files storage bucket.',
      };
      zip.file('manifest.json', JSON.stringify(manifest, null, 2));
      zip.file(
        'README.md',
        `# Full Backup — ${startedAt.toISOString().slice(0, 10)}\n\n` +
          `Generated by: ${manifest.generated_by}\n\n` +
          `Datasets included: ${report.length}\n` +
          `Total rows: ${report.reduce((s, r) => s + r.rows, 0).toLocaleString()}\n\n` +
          `## Restoring\n\nEach \`data/<table>.json\` is a plain JSON array of rows as returned by ` +
          `the Supabase API. Restore by inserting back through the Supabase client; respect FK order ` +
          `(patients → phases → treatment_plans → plan_sections, etc.).\n\n` +
          `## Asset binaries\n\nThis ZIP contains only the asset *records* (with \`file_url\`). ` +
          `Mirror the storage bucket separately if you need the binaries.\n`,
      );

      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      const filename = `full_backup_${startedAt.toISOString().replace(/[:T]/g, '-').slice(0, 19)}.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 200);

      // Audit
      const totalRows = report.reduce((s, r) => s + r.rows, 0);
      if (user?.id) {
        await logAction({
          action: 'export_full_backup',
          target_type: 'admin',
          target_id: user.id,
          target_name: 'Full backup ZIP',
          user_id: user.id,
          user_name: user.email ?? 'admin',
          details: `${report.length} datasets · ${totalRows.toLocaleString()} rows · ${(blob.size / 1024 / 1024).toFixed(2)} MB${errors.length ? ` · ${errors.length} table errors` : ''}`,
          severity: 'critical',
        });
      }

      setLastReport(report.map(r => ({ table: r.table, rows: r.rows })));
      if (errors.length) {
        toast.warning(`Export finished with ${errors.length} error${errors.length === 1 ? '' : 's'}`, {
          description: errors.map(e => `${e.table}: ${e.message}`).slice(0, 3).join(' · '),
        });
      } else {
        toast.success(`Backup ready — ${totalRows.toLocaleString()} rows`, {
          description: filename,
        });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setRunning(false);
      setCurrentLabel(null);
    }
  };

  return (
    <div className="container max-w-5xl mx-auto py-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <FileArchive className="h-6 w-6 text-primary" />
            Admin exports
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Generate a full or partial backup ZIP containing one JSON file per dataset, plus a manifest. Asset binaries are referenced, not embedded.
          </p>
        </div>
        <Badge variant="outline" className="gap-1">
          <ShieldCheck className="h-3 w-3" /> Admin only
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Database className="h-4 w-4" />
            Select datasets ({selected.size}/{DATASETS.length})
          </CardTitle>
          <CardDescription>
            Untick anything you don't need. Large tables (audit_logs, communications) take longer.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {grouped.map(([group, specs]) => {
            const allOn = specs.every(s => selected.has(s.table));
            const someOn = specs.some(s => selected.has(s.table));
            return (
              <div key={group} className="space-y-2">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`grp-${group}`}
                    checked={allOn ? true : someOn ? 'indeterminate' : false}
                    onCheckedChange={() => toggleGroup(specs)}
                    disabled={running}
                  />
                  <label htmlFor={`grp-${group}`} className="text-sm font-medium cursor-pointer">
                    {group}
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pl-6">
                  {specs.map(s => (
                    <label key={s.table} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={selected.has(s.table)}
                        onCheckedChange={() => toggle(s.table)}
                        disabled={running}
                      />
                      <span>{s.label}</span>
                      <code className="ml-auto text-[10px] text-muted-foreground">{s.table}</code>
                    </label>
                  ))}
                </div>
                <Separator className="mt-2" />
              </div>
            );
          })}
        </CardContent>
      </Card>

      {running && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <div className="flex items-center gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span>Exporting{currentLabel ? `: ${currentLabel}` : '…'}</span>
              <span className="ml-auto font-mono">{progress}%</span>
            </div>
            <Progress value={progress} />
          </CardContent>
        </Card>
      )}

      {lastReport && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Last export report</CardTitle>
            <CardDescription>{lastReport.length} datasets · {lastReport.reduce((s, r) => s + r.rows, 0).toLocaleString()} rows</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 text-xs">
              {lastReport.map(r => (
                <div key={r.table} className="flex justify-between border-b py-1">
                  <code className="text-muted-foreground">{r.table}</code>
                  <span className="font-mono">{r.rows.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex justify-end gap-2 sticky bottom-4">
        <Button onClick={runExport} disabled={running || selected.size === 0} size="lg" className="gap-2 shadow-lg">
          {running
            ? <><Loader2 className="h-4 w-4 animate-spin" /> Exporting…</>
            : <><Download className="h-4 w-4" /> Generate backup ZIP</>}
        </Button>
      </div>
    </div>
  );
}
