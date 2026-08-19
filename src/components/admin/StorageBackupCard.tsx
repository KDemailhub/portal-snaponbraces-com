/**
 * StorageBackupCard — Admin → Backup & Restore.
 *
 * Storage objects (clinical PDFs, radiographs, scans, 3D files) are NOT part of
 * the database backup. This card is the only path that copies them out.
 *
 * Design constraint: the binaries must never transit a server response, because
 * server responses are size-limited and a single case can be hundreds of MB. So
 * the server returns a manifest with a signed URL per object, and the browser
 * fetches each object straight from storage, hashes it, and writes it to disk.
 *
 * Two write paths:
 *  - Folder mode (Chrome/Edge, File System Access API): streams each file to a
 *    folder you pick. Memory used is one file at a time — safe at any total size.
 *  - ZIP mode (fallback): builds one ZIP in memory. Refused above 1 GB total,
 *    because the browser tab cannot hold more than that reliably.
 */
import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { HardDrive, FolderDown, FileArchive, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { storageManifest } from '@/lib/storage-backup.functions';
import type { StorageManifest } from '@/lib/storage-backup.server';

const MB = 1024 * 1024;
const ZIP_CEILING = 1024 * MB;
const CONCURRENCY = 4;

function fmt(bytes: number): string {
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(2)} GB`;
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
}

const supportsFolder = () => typeof (window as any).showDirectoryPicker === 'function';

export default function StorageBackupCard() {
  const [manifest, setManifest] = useState<StorageManifest | null>(null);
  const [building, setBuilding] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [bytesDone, setBytesDone] = useState(0);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [skipped, setSkipped] = useState(0);

  // A stray tab close during a multi-minute run loses the whole run's progress
  // report, so make the close deliberate.
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'A storage backup is still running. Closing this tab will stop it.';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  const build = async () => {
    setBuilding(true);
    setManifest(null);
    const t0 = performance.now();
    try {
      const m = await storageManifest();
      setManifest(m as StorageManifest);
      toast.success(`${(m as StorageManifest).total_objects} objects listed in ${Math.round(performance.now() - t0)} ms`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not build the storage manifest');
    } finally {
      setBuilding(false);
    }
  };

  const run = async (mode: 'folder' | 'zip') => {
    if (!manifest) return;
    if (mode === 'zip' && manifest.total_bytes > ZIP_CEILING) {
      toast.error(`This set is ${fmt(manifest.total_bytes)} — too large for a single ZIP. Use Chrome or Edge and choose "Download to folder".`);
      return;
    }
    let dir: any = null;
    let zip: any = null;
    if (mode === 'folder') {
      try { dir = await (window as any).showDirectoryPicker({ mode: 'readwrite' }); }
      catch { return; }
    } else {
      const { default: JSZip } = await import('jszip');
      zip = new JSZip();
    }

    setRunning(true); setDone(0); setBytesDone(0); setElapsed(null); setFailed([]); setSkipped(0);
    const t0 = performance.now();
    const digests: Array<Record<string, unknown>> = [];
    const problems: string[] = [];
    let reused = 0;
    const dirCache = new Map<string, any>();

    const getDir = async (segments: string[]) => {
      let handle = dir;
      let key = '';
      for (const seg of segments) {
        key += `/${seg}`;
        if (dirCache.has(key)) { handle = dirCache.get(key); continue; }
        handle = await handle.getDirectoryHandle(seg.replace(/[^\w.\-]/g, '_'), { create: true });
        dirCache.set(key, handle);
      }
      return handle;
    };

    // Resume: an earlier run in this same folder left a storage-manifest.json.
    // Any object whose file is still on disk and still hashes to the recorded
    // digest is skipped, so a tab close costs only the objects not yet written.
    const prior = new Map<string, Record<string, unknown>>();
    if (mode === 'folder') {
      try {
        const fh = await dir.getFileHandle('storage-manifest.json');
        const parsed = JSON.parse(await (await fh.getFile()).text());
        for (const f of (parsed?.files ?? []) as Array<Record<string, unknown>>) {
          if (f && typeof f['bucket'] === 'string' && typeof f['path'] === 'string') {
            prior.set(`${f['bucket']}/${f['path']}`, f);
          }
        }
      } catch { /* first run in this folder */ }
      if (prior.size) {
        toast.info(`Earlier run found in this folder — ${prior.size} of ${manifest.total_objects} objects will be verified and skipped if unchanged.`);
      }
    }

    const alreadyPresent = async (entry: typeof manifest.entries[number]) => {
      const key = `${entry.bucket}/${entry.path}`;
      const rec = prior.get(key);
      if (!rec || typeof rec['sha256'] !== 'string') return null;
      try {
        const segments = key.split('/');
        const filename = segments.pop()!;
        const target = await getDir(segments);
        const fh = await target.getFileHandle(filename.replace(/[^\w.\-]/g, '_'));
        const buf = await (await fh.getFile()).arrayBuffer();
        if ((await sha256(buf)) !== rec['sha256']) return null;
        return { rec, bytes: buf.byteLength };
      } catch {
        return null;
      }
    };

    const queue = [...manifest.entries];
    const worker = async () => {
      for (;;) {
        const entry = queue.shift();
        if (!entry) return;
        try {
          const present = mode === 'folder' ? await alreadyPresent(entry) : null;
          if (present) {
            digests.push(present.rec);
            setBytesDone(b => b + present.bytes);
            reused += 1;
            setSkipped(s => s + 1);
            setDone(d => d + 1);
            continue;
          }
          if (!entry.url) throw new Error('no signed URL');
          const res = await fetch(entry.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await res.arrayBuffer();
          const hash = await sha256(buf);
          const segments = `${entry.bucket}/${entry.path}`.split('/');
          const filename = segments.pop()!;
          if (mode === 'folder') {
            const target = await getDir(segments);
            const fh = await target.getFileHandle(filename.replace(/[^\w.\-]/g, '_'), { create: true });
            const w = await fh.createWritable();
            await w.write(buf);
            await w.close();
          } else {
            zip.file(`objects/${entry.bucket}/${entry.path}`, buf);
          }
          digests.push({
            bucket: entry.bucket, path: entry.path, size: entry.size,
            bytes_fetched: buf.byteLength, sha256: hash, content_type: entry.mime,
            ref_table: entry.ref_table, ref_id: entry.ref_id, ref_name: entry.ref_name,
          });
          setBytesDone(b => b + buf.byteLength);
        } catch (e) {
          problems.push(`${entry.bucket}/${entry.path}: ${e instanceof Error ? e.message : 'failed'}`);
        } finally {
          setDone(d => d + 1);
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      const ms = performance.now() - t0;
      const out = {
        generated_at: manifest.generated_at,
        completed_at: new Date().toISOString(),
        wall_ms: Math.round(ms),
        mode,
        total_objects: manifest.total_objects,
        total_bytes: manifest.total_bytes,
        resumed_from_existing: reused,
        newly_fetched: digests.length - reused,
        buckets: manifest.buckets,
        files: digests,
        failures: problems,
        covers_database_rows: false,
        notes: 'Binaries only. Database rows are backed up separately via the full backup ZIP on this page. Verify a file by re-hashing it with sha256 and comparing to its entry here.',
      };
      const json = JSON.stringify(out, null, 2);
      if (mode === 'folder') {
        const fh = await dir.getFileHandle('storage-manifest.json', { create: true });
        const w = await fh.createWritable();
        await w.write(new Blob([json], { type: 'application/json' }));
        await w.close();
      } else {
        zip.file('storage-manifest.json', json);
        const blob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `storage_backup_${new Date().toISOString().slice(0, 10)}.zip`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 200);
      }
      setElapsed(Math.round(ms));
      setFailed(problems);
      if (problems.length) toast.warning(`${problems.length} object(s) could not be copied — see the list below.`);
      else if (reused) toast.success(`Resumed — ${reused} of ${manifest.total_objects} already present, ${digests.length - reused} fetched, ${(ms / 1000).toFixed(1)}s`);
      else toast.success(`Copied ${digests.length} objects in ${(ms / 1000).toFixed(1)}s`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Storage backup failed');
    } finally {
      setRunning(false);
    }
  };

  const pct = manifest && manifest.total_objects ? Math.round((done / manifest.total_objects) * 100) : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive className="w-4 h-4" /> Storage backup (files)
        </CardTitle>
        <CardDescription>
          Clinical PDFs, radiographs, scans and 3D files live in storage, not in the database, and are
          not part of the full backup ZIP. Build the manifest, then copy the files to a folder on this
          machine. Files are fetched straight from storage by this browser and hashed as they arrive.
          Re-running into the same folder resumes: objects already written whose SHA-256 still matches
          are skipped, so an interrupted run only costs the objects it had not reached.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button onClick={build} disabled={building || running} variant="outline">
            {building ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            Build manifest
          </Button>
          <Button onClick={() => run('folder')} disabled={!manifest || running || !supportsFolder()}>
            <FolderDown className="w-4 h-4 mr-2" /> Download to folder
          </Button>
          <Button onClick={() => run('zip')} disabled={!manifest || running} variant="secondary">
            <FileArchive className="w-4 h-4 mr-2" /> Download as ZIP
          </Button>
        </div>

        {!supportsFolder() && (
          <p className="text-xs text-muted-foreground">
            This browser cannot write to a folder. ZIP mode holds the whole set in memory and is
            refused above 1 GB — use Chrome or Edge for large sets.
          </p>
        )}

        {manifest && (
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">{manifest.total_objects} objects</Badge>
              <Badge variant="outline">{fmt(manifest.total_bytes)}</Badge>
              <Badge variant="outline">{manifest.unreferenced} with no known referencing row</Badge>
              <Badge variant="outline">links valid until {new Date(manifest.expires_at).toLocaleString()}</Badge>
            </div>
            <ul className="text-xs text-muted-foreground space-y-1">
              {manifest.buckets.map(b => (
                <li key={b.bucket}>
                  <span className="font-mono">{b.bucket}</span> — {b.objects} objects, {fmt(b.bytes)}
                  {b.public ? ' (public)' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(running || elapsed !== null) && manifest && (
          <div className="space-y-2">
            <Progress value={pct} />
            <p className="text-xs text-muted-foreground">
              {done} / {manifest.total_objects} objects · {fmt(bytesDone)} copied
              {skipped > 0 ? ` · ${skipped} already present (skipped)` : ''}
              {elapsed !== null ? ` · finished in ${(elapsed / 1000).toFixed(1)}s` : ''}
            </p>
          </div>
        )}

        {failed.length > 0 && (
          <div className="text-xs text-destructive space-y-1">
            {failed.slice(0, 10).map(f => <div key={f} className="font-mono">{f}</div>)}
            {failed.length > 10 && <div>…and {failed.length - 10} more</div>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}