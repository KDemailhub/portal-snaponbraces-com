/**
 * HubLiveSearch — inline cmdk-style results panel for the IntentBar / MiniHubPill.
 *
 * Performance contract:
 * - 200 ms debounce, single RPC round-trip, no AI.
 * - Renders nothing for queries < 2 chars.
 * - Keyboard-first: ↑/↓ navigate, Enter open, Esc clears via parent.
 * - Caches results 30 s in-memory by query string.
 */
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Loader2, User, Receipt, FileText, ClipboardList, Activity } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { hubSearch, totalHits, type HubSearchResult } from '@/lib/hub-search';
import { prefetchPatient, prefetchInvoice } from '@/lib/prefetch';

export interface HubSearchPick {
  type: 'patient' | 'invoice' | 'case' | 'note' | 'aligner';
  id: string;
  label: string;
  patient_id?: string;
  patient_name?: string;
  raw: unknown;
}

interface Props {
  query: string;
  open: boolean;
  onPick: (pick: HubSearchPick) => void;
  className?: string;
}

const cache = new Map<string, { at: number; data: HubSearchResult }>();
const TTL = 30_000;

export function HubLiveSearch({ query, open, onPick, className }: Props) {
  const [data, setData] = useState<HubSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const reqId = useRef(0);

  useEffect(() => {
    setActive(0);
    const q = query.trim();
    if (!open || q.length < 2) { setData(null); return; }

    const cached = cache.get(q);
    if (cached && Date.now() - cached.at < TTL) { setData(cached.data); return; }

    setLoading(true);
    const myId = ++reqId.current;
    const handle = setTimeout(async () => {
      const r = await hubSearch(q);
      if (reqId.current !== myId) return;
      cache.set(q, { at: Date.now(), data: r });
      setData(r);
      setLoading(false);
    }, 200);
    return () => { clearTimeout(handle); setLoading(false); };
  }, [query, open]);

  const flat = useMemo<HubSearchPick[]>(() => {
    if (!data) return [];
    const list: HubSearchPick[] = [];
    data.patients.forEach((p) => list.push({
      type: 'patient', id: p.id, label: p.patient_name,
      patient_id: p.id, patient_name: p.patient_name, raw: p,
    }));
    data.aligners.forEach((a) => list.push({
      type: 'aligner', id: a.id, label: `${a.patient_name} · Aligner #${a.current_aligner_number}/${a.total_aligners}`,
      patient_id: a.patient_id, patient_name: a.patient_name, raw: a,
    }));
    data.invoices.forEach((i) => list.push({
      type: 'invoice', id: i.id, label: `${i.invoice_number ?? i.display_id ?? 'Invoice'} · ${i.patient_name}`,
      patient_id: i.patient_id ?? undefined, patient_name: i.patient_name, raw: i,
    }));
    data.cases.forEach((c) => list.push({
      type: 'case', id: c.id, label: `${c.display_id ?? 'Case'} · ${c.patient_name}`,
      patient_name: c.patient_name, raw: c,
    }));
    data.notes.forEach((n) => list.push({
      type: 'note', id: n.id, label: `Note · ${n.patient_name}`,
      patient_id: n.patient_id, patient_name: n.patient_name, raw: n,
    }));
    return list;
  }, [data]);

  // Expose keyboard handler to parent via the bubbled keydown.
  // We listen on window only when open + query present.
  useEffect(() => {
    if (!open || flat.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, flat.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
      else if (e.key === 'Enter' && flat[active]) {
        // Only intercept Enter when results are visible AND focus is on an input
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
          e.preventDefault();
          onPick(flat[active]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, flat, active, onPick]);

  if (!open || query.trim().length < 2) return null;

  const hitCount = data ? totalHits(data) : 0;

  return (
    <div
      role="listbox"
      className={cn(
        'absolute left-0 right-0 top-full mt-2 z-50 rounded-xl border bg-popover/95 backdrop-blur-xl shadow-2xl overflow-hidden',
        'animate-fade-in',
        className,
      )}
    >
      {loading && (
        <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Searching…
        </div>
      )}
      {!loading && data && hitCount === 0 && (
        <div className="px-4 py-6 text-sm text-muted-foreground text-center">
          No matches. Press <kbd className="rounded border px-1 py-0.5 mx-1 text-[10px]">Enter</kbd>
          to ask the AI instead.
        </div>
      )}
      {!loading && hitCount > 0 && (
        <ul className="max-h-[60vh] overflow-auto divide-y">
          {flat.map((p, idx) => (
            <li key={`${p.type}-${p.id}`}>
              <button
                type="button"
                onMouseEnter={() => {
                  setActive(idx);
                  // Hover-prefetch — warms cache so click feels instant.
                  if (p.type === 'patient' || p.patient_id) {
                    prefetchPatient(p.patient_id ?? p.id);
                  } else if (p.type === 'invoice') {
                    prefetchInvoice(p.id);
                  }
                }}
                onClick={() => onPick(p)}
                className={cn(
                  'w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors',
                  idx === active ? 'bg-accent' : 'hover:bg-accent/50',
                )}
              >
                <RowIcon type={p.type} />
                <span className="flex-1 truncate">{p.label}</span>
                <Badge variant="outline" className="text-[10px] uppercase tracking-wider">{p.type}</Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RowIcon({ type }: { type: HubSearchPick['type'] }) {
  const cls = 'h-4 w-4 text-muted-foreground shrink-0';
  switch (type) {
    case 'patient':  return <User className={cls} />;
    case 'invoice':  return <Receipt className={cls} />;
    case 'case':     return <ClipboardList className={cls} />;
    case 'note':     return <FileText className={cls} />;
    case 'aligner':  return <Activity className={cls} />;
  }
}
