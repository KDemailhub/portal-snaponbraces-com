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
import { Download, Database, ShieldCheck, Loader2, FileArchive, Upload, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { backupRestore } from '@/lib/backup-restore.functions';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';

type TableName =
  | 'patients' | 'case_requests' | 'case_request_items' | 'phases'
  | 'treatment_plans' | 'plan_sections' | 'plan_remarks'
  | 'production_jobs' | 'production_stages' | 'production_batches'
  | 'invoices' | 'receipts' | 'expenses'
  | 'clinical_findings' | 'clinical_notes' | 'procedure_records'
  | 'appointments' | 'patient_consents' | 'consent_templates' | 'signed_consents'
  | 'aligner_treatments' | 'aligner_changes'
  | 'communications' | 'notifications' | 'tasks'
  | 'inventory_items' | 'inventory_transactions'
  | 'presets' | 'user_roles' | 'user_assignments' | 'profiles'
  | 'audit_logs' | 'edit_history' | 'assets'
  | 'entity_links' | 'journeys' | 'journey_steps' | 'patient_notes'
  | 'shipments' | 'device_lots' | 'vendor_orders' | 'aligner_lots';

interface DatasetSpec {
  table: TableName;
  label: string;
  group: 'Clinical' | 'Cases' | 'Plans' | 'Production' | 'Billing' | 'Admin' | 'Comms' | 'Assets';
}

const DATASETS: DatasetSpec[] = [
  { table: 'patients', label: 'Patients (projects)', group: 'Clinical' },
  { table: 'clinical_findings', label: 'Clinical findings', group: 'Clinical' },
  { table: 'clinical_notes', label: 'Clinical notes', group: 'Clinical' },
  { table: 'patient_notes', label: 'Patient notes (ledger)', group: 'Clinical' },
  { table: 'procedure_records', label: 'Procedure records', group: 'Clinical' },
  { table: 'appointments', label: 'Appointments', group: 'Clinical' },
  { table: 'patient_consents', label: 'Patient consents', group: 'Clinical' },
  { table: 'consent_templates', label: 'Consent templates', group: 'Clinical' },
  { table: 'signed_consents', label: 'Signed consents', group: 'Clinical' },

  { table: 'case_requests', label: 'Case requests', group: 'Cases' },
  { table: 'case_request_items', label: 'Case request items', group: 'Cases' },

  { table: 'phases', label: 'Phases', group: 'Plans' },
  { table: 'treatment_plans', label: 'Treatment plans', group: 'Plans' },
  { table: 'plan_sections', label: 'Plan sections', group: 'Plans' },
  { table: 'plan_remarks', label: 'Plan remarks', group: 'Plans' },
  { table: 'journeys', label: 'Journeys', group: 'Plans' },
  { table: 'journey_steps', label: 'Journey steps', group: 'Plans' },
  { table: 'entity_links', label: 'Entity links (relational graph)', group: 'Plans' },

  { table: 'production_jobs', label: 'Production jobs', group: 'Production' },
  { table: 'production_stages', label: 'Production stages', group: 'Production' },
  { table: 'production_batches', label: 'Production batches', group: 'Production' },
  { table: 'aligner_lots', label: 'Aligner lots', group: 'Production' },
  { table: 'device_lots', label: 'Device lots', group: 'Production' },
  { table: 'vendor_orders', label: 'Vendor orders', group: 'Production' },
  { table: 'shipments', label: 'Shipments', group: 'Production' },
  { table: 'aligner_treatments', label: 'Aligner treatments', group: 'Production' },
  { table: 'aligner_changes', label: 'Aligner changes', group: 'Production' },
  { table: 'inventory_items', label: 'Inventory items', group: 'Production' },
  { table: 'inventory_transactions', label: 'Inventory transactions', group: 'Production' },

  { table: 'invoices', label: 'Invoices', group: 'Billing' },
  { table: 'receipts', label: 'Receipts (payments)', group: 'Billing' },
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

/**
 * Secrets never leave the database in a backup ZIP. Any column whose name
 * matches one of these fragments is replaced with null before the rows are
 * written out — password hints, PIN hashes, share/consent tokens and API
 * secrets have no business sitting in a file on someone's laptop.
 */
const SENSITIVE_KEY_FRAGMENTS = [
  'password', 'hint', 'pin_hash', 'secret', 'api_key', 'token_hash', 'access_token', 'refresh_token',
];

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase();
  return SENSITIVE_KEY_FRAGMENTS.some((f) => k.includes(f));
}

function redactRow(row: unknown): unknown {
  if (!row || typeof row !== 'object') return row;
  const out: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const key of Object.keys(out)) {
    if (isSensitiveKey(key)) out[key] = null;
  }
  return out;
}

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
    all.push(...batch.map(redactRow));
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

  // Restore state — uploaded backup ZIP/JSON parsed into per-table row arrays,
  // restore mode (merge/replace/duplicate), and per-table run progress.
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreTables, setRestoreTables] = useState<{ table: string; count: number; included: boolean }[]>([]);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace' | 'duplicate'>('merge');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreReport, setRestoreReport] = useState<Array<{ table: string; inserted: number; updated: number; deleted: number; errors: string[] }> | null>(null);
  const [restoreRows, setRestoreRows] = useState<Record<string, any[]>>({});

  useEffect(() => { document.title = 'Backup & Restore — Admin'; }, []);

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

  const onPickRestoreFile = async (file: File | null) => {
    setRestoreFile(file);
    setRestoreTables([]);
    setRestoreRows({});
    setRestoreReport(null);
    if (!file) return;
    try {
      const map: Record<string, any[]> = {};
      if (file.name.endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        // Accept either { tables: { name: [...] } } or { name: [...] }
        const tables = (parsed && typeof parsed === 'object' && parsed.tables) ? parsed.tables : parsed;
        for (const [k, v] of Object.entries(tables)) if (Array.isArray(v)) map[k] = v;
      } else if (file.name.endsWith('.zip')) {
        const { default: JSZip } = await import('jszip');
        const zip = await JSZip.loadAsync(file);
        const entries = Object.values(zip.files).filter(f => !f.dir && f.name.startsWith('data/') && f.name.endsWith('.json'));
        for (const entry of entries) {
          const t = entry.name.replace(/^data\//, '').replace(/\.json$/, '');
          const text = await entry.async('string');
          const arr = JSON.parse(text);
          if (Array.isArray(arr)) map[t] = arr;
        }
      } else {
        toast.error('Unsupported file — upload a .zip or .json backup');
        return;
      }
      setRestoreRows(map);
      setRestoreTables(Object.entries(map).map(([table, arr]) => ({ table, count: arr.length, included: true })));
      toast.success(`Parsed ${Object.keys(map).length} tables from backup`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to parse backup');
      setRestoreFile(null);
    }
  };

  const runRestore = async () => {
    const targets = restoreTables.filter(t => t.included);
    if (targets.length === 0) { toast.message('No tables selected to restore.'); return; }
    const warn = restoreMode === 'replace'
      ? `REPLACE will DELETE existing rows in ${targets.length} table(s) and re-insert from the backup. This cannot be undone. Continue?`
      : `${restoreMode === 'duplicate' ? 'Duplicate' : 'Merge'} ${targets.reduce((s, t) => s + t.count, 0).toLocaleString()} rows across ${targets.length} table(s)?`;
    if (!window.confirm(warn)) return;
    setRestoreBusy(true);
    setRestoreReport(null);
    const report: Array<{ table: string; inserted: number; updated: number; deleted: number; errors: string[] }> = [];
    try {
      for (const t of targets) {
        setCurrentLabel(`Restoring ${t.table}…`);
        try {
          const data = await backupRestore({ data: { table: t.table, rows: restoreRows[t.table] ?? [], mode: restoreMode } as never });
          report.push({
            table: t.table,
            inserted: (data as any)?.inserted ?? 0,
            updated: (data as any)?.updated ?? 0,
            deleted: (data as any)?.deleted ?? 0,
            errors: (data as any)?.errors ?? [],
          });
        } catch (e) {
          report.push({ table: t.table, inserted: 0, updated: 0, deleted: 0, errors: [e instanceof Error ? e.message : 'Failed'] });
        }
      }
      setRestoreReport(report);
      const ok = report.filter(r => r.errors.length === 0).length;
      if (ok === report.length) toast.success(`Restore complete — ${report.length} table(s)`);
      else toast.warning(`Restore finished with errors in ${report.length - ok} table(s)`);
    } finally {
      setRestoreBusy(false);
      setCurrentLabel(null);
    }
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
    <div className="container max-w-7xl mx-auto py-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <FileArchive className="h-6 w-6 text-primary" />
            Backup & Restore
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Generate a full or partial backup ZIP (one JSON file per dataset + manifest) and restore from any previous backup. Asset binaries are referenced, not embedded.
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Undo2 className="h-4 w-4" /> Restore from backup
          </CardTitle>
          <CardDescription>
            Upload a backup <code>.zip</code> (from this page) or a single <code>.json</code> file. Choose how conflicts are handled, then run.
            Restores are audit-logged. Replace mode is blocked on auth/audit tables for safety.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept=".zip,.json,application/zip,application/json"
              onChange={(e) => onPickRestoreFile(e.target.files?.[0] ?? null)}
              disabled={restoreBusy}
              className="text-sm"
            />
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Mode:</span>
              {(['merge','replace','duplicate'] as const).map(m => (
                <label key={m} className="flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="restore-mode" checked={restoreMode === m} onChange={() => setRestoreMode(m)} disabled={restoreBusy} />
                  <span className={m === 'replace' ? 'text-destructive font-medium' : ''}>{m}</span>
                </label>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            <strong>Merge</strong> upserts by <code>id</code> (safe, default). <strong>Replace</strong> wipes the table first then re-inserts everything. <strong>Duplicate</strong> strips <code>id</code> and inserts as new rows.
          </p>

          {restoreTables.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 text-xs border rounded-md p-3 max-h-64 overflow-auto">
              {restoreTables.map((t, i) => (
                <label key={t.table} className="flex items-center gap-2 py-1 cursor-pointer">
                  <Checkbox
                    checked={t.included}
                    onCheckedChange={(v) => setRestoreTables(prev => prev.map((x, j) => j === i ? { ...x, included: !!v } : x))}
                    disabled={restoreBusy}
                  />
                  <code className="text-muted-foreground">{t.table}</code>
                  <span className="ml-auto font-mono">{t.count.toLocaleString()}</span>
                </label>
              ))}
            </div>
          )}

          {restoreReport && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 text-xs">
              {restoreReport.map(r => (
                <div key={r.table} className={`border rounded p-2 ${r.errors.length ? 'border-destructive/50' : ''}`}>
                  <div className="font-mono text-[11px]">{r.table}</div>
                  <div className="text-muted-foreground">
                    +{r.inserted} ↻{r.updated} −{r.deleted}
                  </div>
                  {r.errors.length > 0 && <div className="text-destructive text-[11px] truncate" title={r.errors.join(' | ')}>{r.errors[0]}</div>}
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <Button
              onClick={runRestore}
              disabled={restoreBusy || restoreTables.filter(t => t.included).length === 0}
              variant={restoreMode === 'replace' ? 'destructive' : 'default'}
              className="gap-2"
            >
              {restoreBusy
                ? <><Loader2 className="h-4 w-4 animate-spin" /> Restoring…</>
                : <><Upload className="h-4 w-4" /> Run restore ({restoreMode})</>}
            </Button>
          </div>
        </CardContent>
      </Card>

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
