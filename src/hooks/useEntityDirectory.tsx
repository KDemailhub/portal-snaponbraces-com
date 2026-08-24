/**
 * useEntityDirectory — one shared, cached lookup of clinic / doctor / lab /
 * company records so any chip can turn a typed name into a real record id
 * without every page plumbing ids through its own queries.
 *
 * Names are unique per record type in the database, so an exact
 * case/whitespace-insensitive match resolves to exactly one record or none.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export type EntityKind = 'clinic' | 'doctor' | 'lab' | 'company' | 'vendor';

type Directory = Record<string, string>; // `${kind}:${normalisedName}` -> id

let cache: Directory | null = null;
let inflight: Promise<Directory> | null = null;
const subscribers = new Set<(d: Directory) => void>();

export function normaliseEntityName(name?: string | null): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

async function loadDirectory(): Promise<Directory> {
  if (cache) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    const { data } = await supabase
      .from('settings_entities')
      .select('id, entity_name, entity_type')
      .eq('is_deleted', false)
      .in('entity_type', ['clinic', 'doctor', 'lab', 'company', 'vendor'])
      .limit(2000);
    const next: Directory = {};
    (data || []).forEach((row: { id: string; entity_name: string | null; entity_type: string | null }) => {
      const key = `${row.entity_type}:${normaliseEntityName(row.entity_name)}`;
      if (row.entity_type && normaliseEntityName(row.entity_name)) next[key] = row.id;
    });
    cache = next;
    inflight = null;
    subscribers.forEach(fn => fn(next));
    return next;
  })();
  return inflight;
}

/** Drop the cache after a record is created / renamed / removed. */
export function invalidateEntityDirectory() {
  cache = null;
  inflight = null;
  void loadDirectory();
}

export function useEntityDirectory() {
  const [directory, setDirectory] = useState<Directory>(() => cache ?? {});

  useEffect(() => {
    let alive = true;
    const onUpdate = (d: Directory) => { if (alive) setDirectory(d); };
    subscribers.add(onUpdate);
    void loadDirectory().then(onUpdate);
    return () => { alive = false; subscribers.delete(onUpdate); };
  }, []);

  const idFor = (kind: EntityKind, name?: string | null): string | null => {
    const key = `${kind}:${normaliseEntityName(name)}`;
    if (!normaliseEntityName(name)) return null;
    return directory[key] ?? null;
  };

  return { idFor };
}

export default useEntityDirectory;
