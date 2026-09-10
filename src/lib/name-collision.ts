/**
 * Cross-type name-collision lookup (C1 creation guardrail).
 *
 * The workspace holds two different kinds of object that people habitually
 * give the SAME name: an organisation (a tenant, with logins) and a record
 * (clinic / lab / company / doctor / vendor, which work is booked to).
 * "Illusion Aligners" existed four times because nothing ever said so.
 *
 * This is a READ-ONLY warning. It never blocks a save — a real workspace can
 * legitimately have a Lab record and an organisation of the same name — it
 * only makes the duplicate visible before the second one is created.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export type CollisionKind = 'organisation' | 'record';

export interface NameCollision {
  id: string;
  name: string;
  kind: CollisionKind;
  /** Organisation kind, or the record's entity type. */
  subtype: string | null;
}

const normalise = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Looks for existing organisations and records whose name matches what is
 * being typed. Debounced; ignores anything shorter than 3 characters.
 *
 * @param ignore ids that are the row being edited (never a collision with itself)
 */
export function useNameCollision(name: string, ignore: string[] = []) {
  const [matches, setMatches] = useState<NameCollision[]>([]);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const wanted = normalise(name);
    if (wanted.length < 3) {
      setMatches([]);
      return;
    }
    let cancelled = false;
    setChecking(true);
    const t = setTimeout(async () => {
      const like = `%${name.trim()}%`;
      const [orgs, records] = await Promise.all([
        supabase.from('organisations').select('id, name, kind').ilike('name', like).limit(10),
        supabase
          .from('settings_entities')
          .select('id, entity_name, entity_type')
          .eq('is_deleted', false)
          .ilike('entity_name', like)
          .limit(10),
      ]);
      if (cancelled) return;
      const found: NameCollision[] = [
        ...((orgs.data as { id: string; name: string; kind: string }[] | null) ?? []).map((o) => ({
          id: o.id,
          name: o.name,
          kind: 'organisation' as const,
          subtype: o.kind,
        })),
        ...((records.data as { id: string; entity_name: string; entity_type: string }[] | null) ?? []).map((r) => ({
          id: r.id,
          name: r.entity_name,
          kind: 'record' as const,
          subtype: r.entity_type,
        })),
      ].filter((m) => !ignore.includes(m.id) && normalise(m.name) === wanted);
      setMatches(found);
      setChecking(false);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
      setChecking(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, ignore.join(',')]);

  return { matches, checking };
}
