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
import { restoreTransactional, backupManifest } from '@/lib/backup-restore.functions';
import { computeFileChecksums, verifyBackupIntegrity, type IntegrityResult } from '@/lib/backup-integrity';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';
import StorageBackupCard from '@/components/admin/StorageBackupCard';
import SpreadsheetExportCard from '@/components/admin/SpreadsheetExportCard';
import BulkLoadCard from '@/components/admin/BulkLoadCard';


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
  { table: 'presets', label: 'Procedure & fee lists', group: 'Billing' },

  { table: 'profiles', label: 'User profiles', group: 'Admin' },
  { table: 'user_roles', label: 'User roles', group: 'Admin' },
  { table: 'user_assignments', label: 'User assignments', group: 'Admin' },
  { table: 'audit_logs', label: 'Activity history', group: 'Admin' },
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
  // v2 safety: the export manifest's schema fingerprint. Restore refuses without a match.
  const [backupSchemaVersion, setBackupSchemaVersion] = useState<string | null>(null);
  // v2 safety: file-content integrity of the uploaded backup itself.
  const [integrity, setIntegrity] = useState<IntegrityResult | null>(null);
  const [dryReport, setDryReport] = useState<Array<{ table: string; rows_in: number; existing: number; insert: number; update: number; delete: number }> | null>(null);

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
    setBackupSchemaVersion(null);
    setIntegrity(null);
    setDryReport(null);
    if (!file) return;
    try {
      const map: Record<string, any[]> = {};
      let recordedChecksums: any = null;
      if (file.name.endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        // Accept either { tables: { name: [...] } } or { name: [...] }
        const tables = (parsed && typeof parsed === 'object' && parsed.tables) ? parsed.tables : parsed;
        for (const [k, v] of Object.entries(tables)) if (Array.isArray(v)) map[k] = v;
        if (parsed && typeof parsed === 'object' && typeof parsed.schema_version === 'string') {
          setBackupSchemaVersion(parsed.schema_version);
        }
        if (Array.isArray(parsed?.file_checksums)) recordedChecksums = parsed.file_checksums;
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
        const mf = zip.file('manifest.json');
        if (mf) {
          try {
            const parsedMf = JSON.parse(await mf.async('string'));
            if (typeof parsedMf?.schema_version === 'string') setBackupSchemaVersion(parsedMf.schema_version);
            if (Array.isArray(parsedMf?.file_checksums)) recordedChecksums = parsedMf.file_checksums;
          } catch { /* manifest unreadable — restore will refuse below */ }
        }
      } else {
        toast.error('Unsupported file — upload a .zip or .json backup');
        return;
      }
      setRestoreRows(map);
      setRestoreTables(Object.entries(map).map(([table, arr]) => ({ table, count: arr.length, included: true })));

      // Integrity check happens BEFORE the restore buttons become useful: a
      // truncated or hand-edited backup must never reach the database.
      const verdict = await verifyBackupIntegrity(map, recordedChecksums);
      setIntegrity(verdict);
      if (!verdict.verifiable) {
        toast.error('This backup carries no file checksums — restore will be refused. Re-export from this version of the app.');
      } else if (!verdict.ok) {
        toast.error(`Integrity check FAILED on ${verdict.issues.length} table(s) — restore will be refused.`);
      } else {
        toast.success(`Parsed ${Object.keys(map).length} tables · integrity verified (${verdict.checked} checksums)`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to parse backup');
      setRestoreFile(null);
    }
  };

  /**
   * Restore is a SINGLE server call into public.restore_transactional, whose body
   * runs in one transaction: any failure rolls the whole thing back, so a
   * replace-mode restore can never leave a table emptied. Tables are written in
   * a documented FK order, and the call refuses outright when the backup's
   * schema fingerprint does not match the live database.
   */
  const runRestoreCall = async (dryRun: boolean) => {
    const targets = restoreTables.filter(t => t.included);
    if (targets.length === 0) { toast.message('No tables selected to restore.'); return; }
    if (!backupSchemaVersion) {
      toast.error('This backup has no schema version in its manifest — refusing to restore. Re-export from this version of the app.');
      return;
    }
    if (!integrity?.verifiable) {
      toast.error('This backup has no file checksums — refusing to restore. Re-export from this version of the app.');
      return;
    }
    if (!integrity.ok) {
      toast.error('Refusing to restore — the backup file no longer matches its own checksums.', {
        description: integrity.issues.slice(0, 3).map(i => `${i.table}: ${i.detail}`).join(' · '),
      });
      return;
    }
    if (!dryRun) {
      const warn = restoreMode === 'replace'
        ? `REPLACE will DELETE all existing rows in ${targets.length} table(s) and re-insert from the backup, in one transaction. Continue?`
        : `${restoreMode === 'duplicate' ? 'Duplicate' : 'Merge'} ${targets.reduce((s, t) => s + t.count, 0).toLocaleString()} rows across ${targets.length} table(s)?`;
      if (!window.confirm(warn)) return;
    }
    setRestoreBusy(true);
    setRestoreReport(null);
    if (dryRun) setDryReport(null);
    setCurrentLabel(dryRun ? 'Dry run — nothing is being written…' : 'Restoring (single transaction)…');
    try {
      const payload: Record<string, any[]> = {};
      for (const t of targets) payload[t.table] = restoreRows[t.table] ?? [];
      const res: any = await restoreTransactional({
        data: { payload, mode: restoreMode, dryRun, schemaVersion: backupSchemaVersion } as never,
      });
      const rows = (res?.report ?? []) as Array<{ table: string; rows_in: number; existing: number; insert: number; update: number; delete: number }>;
      if (dryRun) {
        setDryReport(rows);
        toast.success(`Dry run complete — ${rows.length} table(s) analysed, nothing written`);
      } else {
        setDryReport(null);
        setRestoreReport(rows.map(r => ({ table: r.table, inserted: r.insert, updated: r.update, deleted: r.delete, errors: [] })));
        toast.success(`Restore committed atomically — ${rows.length} table(s)`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Restore failed — nothing was written (transaction rolled back)');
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
    // Rows as written into the ZIP, kept for the file-content checksums.
    const exported: Record<string, unknown[]> = {};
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
          exported[table] = rows;
          report.push({ table, rows: rows.length, bytes: json.length });
        } catch (e) {
          errors.push({ table, message: e instanceof Error ? e.message : String(e) });
        }
        setProgress(Math.round(((i + 1) / tables.length) * 100));
      }

      // Manifest + README. The server-side manifest carries the schema
      // fingerprint and per-table checksums that restore validates against.
      let serverManifest: any = null;
      try {
        serverManifest = await backupManifest();
      } catch {
        toast.warning('Could not read the schema manifest — this backup will not be restorable.');
      }
      // File-content checksums, computed over exactly the rows written above.
      // Restore recomputes these and refuses on any mismatch.
      const fileChecksums = await computeFileChecksums(exported);
      const manifest = {
        generated_at: startedAt.toISOString(),
        generated_by: user?.email ?? user?.id ?? 'unknown',
        application: 'snaponbraces clinical OS',
        format_version: '2.0',
        schema_version: serverManifest?.schema_version ?? null,
        table_checksums: serverManifest?.tables ?? [],
        file_checksums: fileChecksums,
        covers_storage_objects: false,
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
          `the backend API. Restore ONLY through Admin → Backup & Restore on this app: that path runs ` +
          `the whole restore in one transaction, in a documented foreign-key order, verifies this ` +
          `manifest's \`schema_version\` against the live database, and verifies every ` +
          `\`file_checksums\` entry against the files in this ZIP. Editing any \`data/*.json\` file ` +
          `invalidates its checksum and the restore will be refused.\n\n` +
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

      <SpreadsheetExportCard />

      <BulkLoadCard />

      <StorageBackupCard />


      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Undo2 className="h-4 w-4" /> Restore from backup
          </CardTitle>
          <CardDescription>
            Upload a backup <code>.zip</code> (from this page) or a single <code>.json</code> file. Choose how conflicts are handled, then run.
            Restores run as a <strong>single transaction</strong> in a documented foreign-key order — if anything fails, nothing is written.
            A backup is refused unless its manifest schema version matches this database. Restores are audit-logged, and replace mode is
            blocked on auth/audit tables. <strong>Storage files (asset binaries) are not covered by backup or restore.</strong>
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

          {restoreFile && (
            <div className="text-xs space-y-1">
              {backupSchemaVersion
                ? <span className="text-muted-foreground">Manifest schema version <code>{backupSchemaVersion.slice(0, 12)}…</code> found.</span>
                : <span className="text-destructive">No schema version in this backup's manifest — restore will be refused.</span>}
              {integrity && (
                integrity.ok ? (
                  <p className="text-muted-foreground">
                    File integrity verified — {integrity.checked} table checksum{integrity.checked === 1 ? '' : 's'} match the manifest.
                  </p>
                ) : !integrity.verifiable ? (
                  <p className="text-destructive">
                    This backup carries no file checksums — restore will be refused.
                  </p>
                ) : (
                  <div className="text-destructive space-y-0.5">
                    <p className="font-medium">File integrity FAILED — restore will be refused.</p>
                    {integrity.issues.slice(0, 6).map(i => (
                      <p key={`${i.table}-${i.kind}`}><code>{i.table}</code>: {i.detail}</p>
                    ))}
                  </div>
                )
              )}
            </div>
          )}

          {dryReport && (
            <div className="border rounded-md p-3 space-y-1">
              <div className="text-xs font-medium">Dry run — nothing written</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 text-xs">
                {dryReport.map(r => (
                  <div key={r.table} className="border rounded p-2">
                    <div className="font-mono text-[11px]">{r.table}</div>
                    <div className="text-muted-foreground">
                      would insert {r.insert} · update {r.update} · delete {r.delete} (currently {r.existing})
                    </div>
                  </div>
                ))}
              </div>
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

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => runRestoreCall(true)}
              disabled={restoreBusy || restoreTables.filter(t => t.included).length === 0 || !integrity?.ok}
              className="gap-2"
            >
              {restoreBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Dry run
            </Button>
            <Button
              onClick={() => runRestoreCall(false)}
              disabled={restoreBusy || restoreTables.filter(t => t.included).length === 0 || !integrity?.ok}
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
