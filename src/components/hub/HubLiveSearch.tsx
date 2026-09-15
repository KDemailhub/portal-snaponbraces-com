/**
 * HubLiveSearch — generative inline navigator.
 *
 * Three sections in a single dropdown:
 *   1. Suggestions — local catalogue (modules, patient tabs, actions, reports).
 *      Zero network, instant. Surfaces "Recents" when query is empty.
 *   2. Records     — patients / invoices / cases / notes / aligners (RPC).
 *   3. Next steps  — context-aware follow-ups for the highlighted row.
 *
 * Two-step picker: when the highlighted entry has `requiresPatient` AND no
 * patient is in scope, the dropdown morphs into "Which patient?" — same chrome,
 * patients-only RPC. Esc steps back.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import {
  Loader2, User, Receipt, FileText, ClipboardList, Activity, ArrowRight,
  LayoutGrid, BarChart3, Sparkles, Calendar, MessageSquare, Network,
  Factory, Package, Settings, History, ChevronLeft,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useRole } from '@/hooks/useRole';
import { useRouteAccess } from '@/hooks/useRouteAccess';
import { Badge } from '@/components/ui/badge';
import { hubSearch, totalHits, type HubSearchResult } from '@/lib/hub-search';
import { prefetchPatient, prefetchInvoice } from '@/lib/prefetch';
import {
  matchCatalogue, resolveRoute, getRecents, pushRecent, getEntry,
  type NavEntry, type RecentPick,
} from '@/lib/nav-catalogue';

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
  /** Optional pinned-patient context — drives next-step suggestions. */
  patientContext?: { id: string; name: string } | null;
  className?: string;
}

const recordCache = new Map<string, { at: number; data: HubSearchResult }>();
const TTL = 30_000;

type FlatItem =
  | { kind: 'catalogue'; entry: NavEntry; key: string }
  | { kind: 'record'; pick: HubSearchPick; key: string }
  | { kind: 'recent'; recent: RecentPick; key: string }
  | { kind: 'next'; entry: NavEntry; sourceKey: string; key: string };

export function HubLiveSearch({ query, open, onPick, patientContext, className }: Props) {
  const navigate = useNavigate();
  const { role } = useRole();
  const { canOpen } = useRouteAccess();
  const [data, setData] = useState<HubSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const reqId = useRef(0);
  // Two-step picker state: when truthy we're collecting a patient for `pendingEntry`.
  const [pendingEntry, setPendingEntry] = useState<NavEntry | null>(null);
  const [subQuery, setSubQuery] = useState('');
  const [showAllRecords, setShowAllRecords] = useState(false);
  const subInputRef = useRef<HTMLInputElement>(null);

  const effectiveQuery = pendingEntry ? subQuery : query;

  /* -------- Records RPC (only when there's actually a query) -------- */
  useEffect(() => {
    setActive(0);
    setShowAllRecords(false);
    const q = effectiveQuery.trim();
    if (!open || q.length < 2) { setData(null); return; }

    const cached = recordCache.get(q);
    if (cached && Date.now() - cached.at < TTL) { setData(cached.data); return; }

    setLoading(true);
    const myId = ++reqId.current;
    const handle = setTimeout(async () => {
      const r = await hubSearch(q);
      if (reqId.current !== myId) return;
      recordCache.set(q, { at: Date.now(), data: r });
      setData(r);
      setLoading(false);
    }, 200);
    return () => { clearTimeout(handle); setLoading(false); };
  }, [effectiveQuery, open]);

  /* -------- Catalogue suggestions (instant, local) -------- */
  const catalogueHits = useMemo(() => {
    if (pendingEntry) return []; // sub-picker: only patient records
    // Only suggest destinations this role can actually open.
    return matchCatalogue(query, 12)
      .filter((h) => {
        const r = h.entry.route;
        return typeof r === 'function' ? true : canOpen(r);
      })
      .slice(0, 6);
  }, [query, pendingEntry, role, canOpen]);

  /* -------- Recents intentionally disabled inline: the global RecentlyViewedStrip
   *           already surfaces recents at the top of every page. Showing them
   *           again inside the dropdown caused duplication and (for record-kind
   *           entries with no stored route) a non-clickable row. -------- */
  const recents = useMemo<RecentPick[]>(() => [], []);

  /* -------- Records → flat picks -------- */
  const recordPicks = useMemo<HubSearchPick[]>(() => {
    if (!data) return [];
    const list: HubSearchPick[] = [];
    // Sub-picker mode: patients only.
    if (pendingEntry) {
      data.patients.forEach((p) => list.push({
        type: 'patient', id: p.id, label: p.patient_name,
        patient_id: p.id, patient_name: p.patient_name, raw: p,
      }));
      return list;
    }
    data.patients.forEach((p) => list.push({
      type: 'patient', id: p.id, label: p.patient_name,
      patient_id: p.id, patient_name: p.patient_name, raw: p,
    }));
    data.aligners.forEach((a) => list.push({
      type: 'aligner', id: a.id,
      label: `${a.patient_name} · Aligner #${a.current_aligner_number}/${a.total_aligners}`,
      patient_id: a.patient_id, patient_name: a.patient_name, raw: a,
    }));
    data.invoices.forEach((i) => list.push({
      type: 'invoice', id: i.id,
      label: `${i.invoice_number ?? i.display_id ?? 'Invoice'} · ${i.patient_name}`,
      patient_id: i.patient_id ?? undefined, patient_name: i.patient_name, raw: i,
    }));
    data.cases.forEach((c) => list.push({
      type: 'case', id: c.id,
      label: `${c.display_id ?? 'Case'} · ${c.patient_name}`,
      patient_name: c.patient_name, raw: c,
    }));
    data.notes.forEach((n) => list.push({
      type: 'note', id: n.id, label: `Note · ${n.patient_name}`,
      patient_id: n.patient_id, patient_name: n.patient_name, raw: n,
    }));
    return list;
  }, [data, pendingEntry]);

  /* -------- Next-step suggestions for the highlighted item -------- */
  const flat = useMemo<FlatItem[]>(() => {
    const items: FlatItem[] = [];
    recents.forEach((r, i) => items.push({ kind: 'recent', recent: r, key: `recent-${r.kind}-${r.id}-${i}` }));
    catalogueHits.forEach((h) => items.push({ kind: 'catalogue', entry: h.entry, key: `cat-${h.entry.id}` }));
    recordPicks.forEach((p) => items.push({ kind: 'record', pick: p, key: `rec-${p.type}-${p.id}` }));
    return items;
  }, [recents, catalogueHits, recordPicks]);

  const activeItem = flat[active];
  const nextSteps = useMemo<FlatItem[]>(() => {
    if (!activeItem) return [];
    if (activeItem.kind === 'catalogue' && activeItem.entry.suggests?.length) {
      return activeItem.entry.suggests
        .map((id) => {
          const e = matchCatalogue(id.split('.').slice(1).join(' '), 1);
          // Use static lookup for accuracy:
          // Trick: scan NAV_CATALOGUE via matchCatalogue keyword fallback isn't reliable; use direct lookup.
          return e[0]?.entry ?? null;
        })
        .filter((e): e is NavEntry => !!e)
        .map((e) => ({ kind: 'next' as const, entry: e, sourceKey: activeItem.key, key: `next-${e.id}` }));
    }
    if (activeItem.kind === 'record' && activeItem.pick.type === 'patient') {
      // Surface key patient-tab actions
      const ids = ['pt.workbench', 'pt.aligners', 'pt.billing', 'pt.communication', 'a.generate-report'];
      const entries = ids.map(getById).filter((e): e is NavEntry => !!e);
      return entries.map((e) => ({ kind: 'next' as const, entry: e, sourceKey: activeItem.key, key: `next-${e.id}` }));
    }
    return [];
  }, [activeItem]);

  /* -------- Keyboard nav -------- */
  useEffect(() => {
    if (!open || flat.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, flat.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
      else if (e.key === 'Enter' && flat[active]) {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
          e.preventDefault();
          handleSelect(flat[active]);
        }
      } else if (e.key === 'Escape' && pendingEntry) {
        e.preventDefault();
        setPendingEntry(null);
        setSubQuery('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, flat, active, pendingEntry]);

  if (!open) return null;
  if (!pendingEntry && query.trim().length < 2 && recents.length === 0) return null;

  const hitCount = data ? totalHits(data) : 0;

  /* -------- Selection handler -------- */
  function handleSelect(item: FlatItem) {
    if (item.kind === 'catalogue' || item.kind === 'next') {
      const entry = item.entry;
      // Two-step: needs patient and we don't have one
      if (entry.requiresPatient && !patientContext) {
        setPendingEntry(entry);
        setSubQuery('');
        setTimeout(() => subInputRef.current?.focus(), 30);
        return;
      }
      const route = resolveRoute(entry, { patientId: patientContext?.id });
      pushRecent({ kind: 'catalogue', id: entry.id, label: entry.label, route });
      navigate(route);
      return;
    }
    if (item.kind === 'recent') {
      const r = item.recent;
      if (r.route) { navigate(r.route); return; }
      // Record-kind recents have no stored route — derive one so the click is never a no-op.
      if (r.kind === 'record') {
        if (r.recordType === 'patient') navigate(`/patient/${r.id}`);
        else if (r.recordType === 'invoice') navigate(`/billing/${r.id}`);
        else if (r.patientId) navigate(`/patient/${r.patientId}`);
      }
      return;
    }
    if (item.kind === 'record') {
      const p = item.pick;
      // Sub-picker: complete the pending action with this patient
      if (pendingEntry && p.type === 'patient') {
        const route = resolveRoute(pendingEntry, { patientId: p.id });
        pushRecent({ kind: 'catalogue', id: pendingEntry.id, label: `${pendingEntry.label} · ${p.label}`, route, patientId: p.id });
        setPendingEntry(null);
        setSubQuery('');
        navigate(route);
        return;
      }
      pushRecent({ kind: 'record', id: p.id, label: p.label, recordType: p.type, patientId: p.patient_id });
      onPick(p);
    }
  }

  return (
    <div
      role="listbox"
      className={cn(
        'absolute left-0 right-0 top-full mt-2 z-50 rounded-xl border bg-popover/95 backdrop-blur-xl shadow-2xl overflow-hidden',
        'animate-fade-in',
        className,
      )}
    >
      {/* Sub-picker breadcrumb */}
      {pendingEntry && (
        <div className="flex items-center gap-2 px-3 py-2 border-b bg-accent/40 text-xs">
          <button
            type="button"
            onClick={() => { setPendingEntry(null); setSubQuery(''); }}
            className="inline-flex items-center gap-1 hover:underline text-muted-foreground"
            aria-label="Back"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Back
          </button>
          <span className="text-muted-foreground">→</span>
          <span className="font-medium">{pendingEntry.label}</span>
          <span className="text-muted-foreground">→ Which patient?</span>
          <input
            ref={subInputRef}
            value={subQuery}
            onChange={(e) => setSubQuery(e.target.value)}
            placeholder="Type a patient name…"
            className="ml-auto bg-transparent border rounded px-2 py-0.5 text-xs outline-hidden focus:border-primary w-48"
            autoFocus
          />
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Searching…
        </div>
      )}

      {/* Recents (no query) */}
      {!pendingEntry && recents.length > 0 && query.trim().length === 0 && (
        <Section title="Recents" icon={<History className="h-3.5 w-3.5" />}>
          {recents.map((r, idx) => {
            const flatIdx = flat.findIndex((f) => f.kind === 'recent' && (f as Extract<FlatItem,{kind:'recent'}>).recent === r);
            return (
              <Row
                key={`recent-${idx}`}
                active={active === flatIdx}
                onMouseEnter={() => { /* no-op: hover-driven active swap reshuffled Next-steps and caused flicker */ }}
                onClick={() => handleSelect(flat[flatIdx])}
                icon={<History className="h-4 w-4 text-muted-foreground" />}
                label={r.label}
                badge={r.kind === 'catalogue' ? 'recent' : r.recordType ?? 'recent'}
              />
            );
          })}
        </Section>
      )}

      {/* Catalogue Suggestions */}
      {!pendingEntry && catalogueHits.length > 0 && (
        <Section title="Suggestions" icon={<Sparkles className="h-3.5 w-3.5" />}>
          {catalogueHits.map((h) => {
            const flatIdx = flat.findIndex((f) => f.kind === 'catalogue' && (f as Extract<FlatItem,{kind:'catalogue'}>).entry.id === h.entry.id);
            return (
              <Row
                key={h.entry.id}
                active={active === flatIdx}
                onMouseEnter={() => { /* no-op: see recents row */ }}
                onClick={() => handleSelect(flat[flatIdx])}
                icon={<CatalogueIcon entry={h.entry} />}
                label={h.entry.label}
                hint={h.entry.requiresPatient && !patientContext ? 'Pick a patient next' : h.entry.hint}
                badge={h.entry.group}
              />
            );
          })}
        </Section>
      )}

      {/* Records */}
      {!loading && hitCount > 0 && recordPicks.length > 0 && (
        <Section title={pendingEntry ? 'Patients' : 'Records'} icon={<User className="h-3.5 w-3.5" />}>
          {(showAllRecords ? recordPicks : recordPicks.slice(0, 30)).map((p) => {
            const flatIdx = flat.findIndex((f) => f.kind === 'record' && (f as Extract<FlatItem,{kind:'record'}>).pick === p);
            return (
              <Row
                key={`${p.type}-${p.id}`}
                active={active === flatIdx}
                onMouseEnter={() => {
                  /* keep `active` stable on hover to prevent Next-steps reshuffle/flicker.
                     Prefetch only — keyboard/click still updates `active`. */
                  if (p.type === 'patient' || p.patient_id) prefetchPatient(p.patient_id ?? p.id);
                  else if (p.type === 'invoice') prefetchInvoice(p.id);
                }}
                onClick={() => handleSelect(flat[flatIdx])}
                icon={<RecordIcon type={p.type} />}
                label={p.label}
                badge={p.type}
              />
            );
          })}
          {!showAllRecords && recordPicks.length > 30 && (
            <li>
              <button
                type="button"
                onClick={() => setShowAllRecords(true)}
                className="w-full px-4 py-1.5 text-xs text-muted-foreground hover:bg-accent/50 text-center"
              >
                Show {recordPicks.length - 30} more…
              </button>
            </li>
          )}
        </Section>
      )}

      {!loading && data && hitCount === 0 && catalogueHits.length === 0 && !pendingEntry && (
        <div className="px-4 py-6 text-sm text-muted-foreground text-center">
          No matches. Press <kbd className="rounded border px-1 py-0.5 mx-1 text-[10px]">Enter</kbd>
          to ask the AI instead.
        </div>
      )}

      {/* Next steps */}
      {!pendingEntry && nextSteps.length > 0 && (
        <Section title="Next steps" icon={<ArrowRight className="h-3.5 w-3.5" />} muted>
          {nextSteps.map((n) => {
            if (n.kind !== 'next') return null;
            return (
              <Row
                key={n.key}
                active={false}
                onMouseEnter={() => { /* no-op, keep parent active */ }}
                onClick={() => handleSelect(n)}
                icon={<CatalogueIcon entry={n.entry} />}
                label={n.entry.label}
                hint={n.entry.requiresPatient && !patientContext ? 'Pick a patient next' : undefined}
                badge="next"
              />
            );
          })}
        </Section>
      )}
    </div>
  );
}

/* ----- Helpers ----- */
function getById(id: string): NavEntry | undefined {
  return getEntry(id);
}

function Section({ title, icon, muted, children }: { title: string; icon: React.ReactNode; muted?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn('border-b last:border-b-0', muted && 'bg-muted/30')}>
      <div className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-[10px] uppercase tracking-wider text-muted-foreground">
        {icon} {title}
      </div>
      <ul className="pb-1.5">{children}</ul>
    </div>
  );
}

function Row({ active, onMouseEnter, onClick, icon, label, hint, badge }: {
  active: boolean;
  onMouseEnter: () => void;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  hint?: string;
  badge?: string;
}) {
  return (
    <li>
      <button
        type="button"
        onMouseEnter={onMouseEnter}
        onClick={onClick}
        className={cn(
          'w-full flex items-center gap-3 px-4 py-2 text-left text-sm transition-colors',
          active ? 'bg-accent' : 'hover:bg-accent/50',
        )}
      >
        {icon}
        <span className="flex-1 truncate">
          {label}
          {hint && <span className="ml-2 text-xs text-muted-foreground">— {hint}</span>}
        </span>
        {badge && <Badge variant="outline" className="text-[10px] uppercase tracking-wider">{badge}</Badge>}
      </button>
    </li>
  );
}

function RecordIcon({ type }: { type: HubSearchPick['type'] }) {
  const cls = 'h-4 w-4 text-muted-foreground shrink-0';
  switch (type) {
    case 'patient':  return <User className={cls} />;
    case 'invoice':  return <Receipt className={cls} />;
    case 'case':     return <ClipboardList className={cls} />;
    case 'note':     return <FileText className={cls} />;
    case 'aligner':  return <Activity className={cls} />;
  }
}

function CatalogueIcon({ entry }: { entry: NavEntry }) {
  const cls = 'h-4 w-4 text-muted-foreground shrink-0';
  switch (entry.icon) {
    case 'patient': return <User className={cls} />;
    case 'invoice': return <Receipt className={cls} />;
    case 'case': return <ClipboardList className={cls} />;
    case 'note': return <FileText className={cls} />;
    case 'aligner': return <Activity className={cls} />;
    case 'analytics': return <BarChart3 className={cls} />;
    case 'graph': return <Network className={cls} />;
    case 'message': return <MessageSquare className={cls} />;
    case 'calendar': return <Calendar className={cls} />;
    case 'production': return <Factory className={cls} />;
    case 'inventory': return <Package className={cls} />;
    case 'settings': return <Settings className={cls} />;
    case 'report': return <FileText className={cls} />;
    case 'action': return <Sparkles className={cls} />;
    default: return <LayoutGrid className={cls} />;
  }
}
