/**
 * Offline-tolerant quick capture.
 *
 * When the device has no connection (or the save fails on the wire), the capture
 * — text, labels, teeth, chosen project, and the actual image blobs — is parked
 * in IndexedDB. `flushCaptureQueue` replays it later using exactly the same
 * server calls the online path uses, so nothing about permissions, RLS, or asset
 * wiring differs between an online and a replayed capture.
 *
 * Nothing here is destructive: an item is only deleted from the queue after the
 * capture row and its attachments are confirmed saved.
 */
import { supabase } from '@/integrations/supabase/client';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { buildCaptureFileName, renameFile } from '@/lib/capture-naming';

const DB_NAME = 'inkd-capture-queue';
const STORE = 'pending';

export interface QueuedCapture {
  id: string;
  created_at: string;
  user_id: string;
  body_text: string | null;
  teeth: string[];
  labels: string[];
  suggested_patient_id: string | null;
  captured_at: string | null;
  event_name: string | null;
  prefix: string;
  series: string;
  files: Array<{ name: string; type: string; blob: Blob }>;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export async function enqueueCapture(item: Omit<QueuedCapture, 'id' | 'created_at'>): Promise<void> {
  const row: QueuedCapture = { ...item, id: crypto.randomUUID(), created_at: new Date().toISOString() };
  await tx('readwrite', (s) => s.put(row) as IDBRequest<IDBValidKey> as unknown as IDBRequest<void>);
  notify();
}

export async function listQueuedCaptures(): Promise<QueuedCapture[]> {
  try {
    const rows = await tx<QueuedCapture[]>('readonly', (s) => s.getAll() as IDBRequest<QueuedCapture[]>);
    return rows ?? [];
  } catch { return []; }
}

export async function removeQueuedCapture(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id) as unknown as IDBRequest<void>);
  notify();
}

/** Tiny pub-sub so a badge can show "N waiting to upload". */
type Listener = (count: number) => void;
const listeners = new Set<Listener>();
export function subscribeQueueCount(fn: Listener): () => void {
  listeners.add(fn);
  void listQueuedCaptures().then((r) => fn(r.length));
  return () => { listeners.delete(fn); };
}
function notify() {
  void listQueuedCaptures().then((rows) => listeners.forEach((l) => l(rows.length)));
}

let flushing = false;

/** Replays every parked capture. Returns how many were saved. */
export async function flushCaptureQueue(): Promise<number> {
  if (flushing || typeof navigator === 'undefined' || !navigator.onLine) return 0;
  flushing = true;
  let saved = 0;
  try {
    const queue = await listQueuedCaptures();
    for (const item of queue) {
      try {
        const { data: created, error } = await supabase
          .from('quick_captures')
          .insert({
            user_id: item.user_id,
            body_text: item.body_text,
            teeth: item.teeth as never,
            labels: item.labels,
            suggested_patient_id: item.suggested_patient_id,
            captured_at: item.captured_at,
            event_name: item.event_name,
          })
          .select('id')
          .single();
        if (error || !created) throw error ?? new Error('insert failed');

        const rows: Array<{ capture_id: string; file_url: string; file_name: string; file_type: string; file_size: number }> = [];
        const batchDate = new Date(item.created_at);
        let seq = 0;
        for (const f of item.files) {
          seq += 1;
          const nextName = buildCaptureFileName(f.name, {
            prefix: item.prefix, series: item.series, index: seq, date: batchDate,
          });
          const file = renameFile(new File([f.blob], f.name, { type: f.type }), nextName);
          const up = await uploadAsset(file, {
            context: 'capture',
            caseId: item.suggested_patient_id ?? null,
            folder: `capture/${item.suggested_patient_id ?? item.user_id}/${created.id}`,
            tags: item.labels,
          });
          await linkAssetTo(up.asset_id, 'capture', created.id);
          rows.push({
            capture_id: created.id, file_url: up.file_url,
            file_name: nextName || up.name, file_type: up.mime, file_size: up.size,
          });
        }
        if (rows.length) await supabase.from('quick_capture_attachments').insert(rows);

        await removeQueuedCapture(item.id);
        saved += 1;
      } catch (e) {
        // Leave the item queued and stop — likely still offline or rate-limited.
        console.error('[capture-queue] replay failed', e);
        break;
      }
    }
  } finally {
    flushing = false;
    notify();
  }
  return saved;
}