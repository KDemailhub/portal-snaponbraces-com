/**
 * PatientNotesLedger — unified, descending stream of every note attached to
 * a patient/project. Combines:
 *   • Manual notes (source = 'manual') the user types here.
 *   • Auto-generated entries written by DB triggers when a finding,
 *     procedure, consent, invoice or receipt is created / status-changed.
 *
 * Rendered in two flavours:
 *   - <PatientNotesLedger patientId={id} /> — full page tab (200 rows, all sources, all dates).
 *   - <PatientNotesLedger patientId={id} embedded /> — compact under-the-chart
 *     reconciliation surface (defaults to 20 rows + Today filter, plus a
 *     "View full ledger →" deep-link to the top-level Ledger tab).
 *
 * Author identity is joined from `profiles_public` so multi-user
 * reconciliation (other clinicians' findings/comments for this patient) is
 * obvious at a glance.
 */
import { useEffect, useState, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ScrollText, Plus, Trash2, Stethoscope, ClipboardList, FileSignature, Receipt, CreditCard, Pencil, ArrowRight, User, Mic, ChevronDown, ChevronRight, Clock } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAssetUrl } from '@/hooks/useAssetUrl';

interface PatientNote {
  id: string;
  patient_id: string;
  source: string;
  source_ref_id: string | null;
  body: string;
  tags: any;
  author_id: string | null;
  is_edited: boolean;
  created_at: string;
}

const SOURCE_META: Record<string, { label: string; color: string; Icon: typeof Stethoscope }> = {
  manual:    { label: 'Note',      color: 'bg-muted text-foreground',                                Icon: Pencil },
  finding:   { label: 'Finding',   color: 'bg-warning/15 text-warning',     Icon: Stethoscope },
  procedure: { label: 'Procedure', color: 'bg-info/15 text-info',        Icon: ClipboardList },
  consent:   { label: 'Consent',   color: 'bg-primary/15 text-primary',  Icon: FileSignature },
  invoice:   { label: 'Invoice',   color: 'bg-success/15 text-success', Icon: Receipt },
  receipt:   { label: 'Receipt',   color: 'bg-success/15 text-success',        Icon: CreditCard },
  voice:     { label: 'Voice',     color: 'bg-destructive/15 text-destructive',        Icon: Mic },
  'ai-voice':{ label: 'AI Voice',  color: 'bg-destructive/15 text-destructive',        Icon: Mic },
};

type DateFilter = 'today' | '7d' | 'all';

/** Sources a person typed or dictated, as opposed to the automatic audit trail. */
const PEOPLE_WRITTEN = new Set(['manual', 'voice', 'ai-voice']);

interface Props {
  patientId: string;
  /** Compact under-chart variant. Defaults to 20 rows + Today + no page header. */
  embedded?: boolean;
  /** Only notes and transcripts written by people; hides the automatic trail. */
  onlyPeopleWritten?: boolean;
  /** Only the automatic trail (created / started / completed, invoices, consents). */
  onlyAutomatic?: boolean;
}

export default function PatientNotesLedger({ patientId, embedded = false, onlyPeopleWritten = false, onlyAutomatic = false }: Props) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const [notes, setNotes] = useState<PatientNote[]>([]);
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  // A named section already narrows what is shown, so it opens on everything
  // rather than only today — otherwise a collapsed section looks empty.
  const sectioned = onlyPeopleWritten || onlyAutomatic;
  const [dateFilter, setDateFilter] = useState<DateFilter>(embedded && !sectioned ? 'today' : 'all');
  const [expanded, setExpanded] = useState(!embedded);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const limit = embedded ? (expanded ? 60 : 20) : 200;

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('patient_notes')
      .select('id, patient_id, source, source_ref_id, body, tags, author_id, is_edited, created_at')
      .eq('patient_id', patientId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) toast.error('Failed to load patient ledger');
    const rows = (data || []) as PatientNote[];
    setNotes(rows);

    // Resolve author display names in one round trip.
    const ids = Array.from(new Set(rows.map(r => r.author_id).filter(Boolean))) as string[];
    if (ids.length) {
      const { data: profs } = await supabase
        .from('profiles_public')
        .select('user_id, display_name')
        .in('user_id', ids)
        .limit(500);
      const map: Record<string, string> = {};
      (profs || []).forEach((p: any) => { map[p.user_id] = p.display_name || 'Unknown'; });
      setAuthors(map);
    } else {
      setAuthors({});
    }
    setLoading(false);
  }, [patientId, limit]);

  useEffect(() => { load(); }, [load]);

  // Realtime: any insert/update/delete on this patient's notes refreshes the
  // ledger. The channel topic includes a per-mount nonce so a fast remount
  // never reuses a still-subscribed topic and then tries to attach callbacks.
  useEffect(() => {
    const topicNonce = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`;

    const channel = supabase.channel(
      `patient_notes_${patientId}_${embedded ? 'emb' : 'full'}_${topicNonce}`
    );

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_notes', filter: `patient_id=eq.${patientId}` }, () => load())
      .subscribe();

    return () => { void supabase.removeChannel(channel); };
  }, [patientId, embedded, load]);

  const addNote = async () => {
    if (!user || !body.trim()) return;
    setSaving(true);
    const { error } = await supabase.from('patient_notes').insert({
      patient_id: patientId,
      source: 'manual',
      body: body.trim(),
      author_id: user.id,
    });
    setSaving(false);
    if (error) { toast.error(`Failed: ${error.message}`); return; }
    setBody('');
    toast.success('Note added');
    load();
  };

  const deleteNote = (id: string) => { setDeleteId(id); };
  const doDeleteNote = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from('patient_notes').update({ is_deleted: true }).eq('id', deleteId);
    if (error) { toast.error('Delete failed'); return; }
    setNotes(prev => prev.filter(n => n.id !== deleteId));
    setDeleteId(null);
  };

  // Source + date filtering happens client-side over the latest fetched window.
  const filtered = useMemo(() => {
    const now = Date.now();
    const cutoff = dateFilter === 'today'
      ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
      : dateFilter === '7d' ? now - 7 * 24 * 3600_000 : 0;
    return notes
      .filter(n => (onlyPeopleWritten ? PEOPLE_WRITTEN.has(n.source) : true))
      .filter(n => (onlyAutomatic ? !PEOPLE_WRITTEN.has(n.source) : true))
      .filter(n => filter === 'all' || n.source === filter)
      .filter(n => new Date(n.created_at).getTime() >= cutoff);
  }, [notes, filter, dateFilter, onlyPeopleWritten, onlyAutomatic]);

  // Group same-entity state changes (e.g. procedure planned→in_progress→completed)
  // into one card with an inner timeline. Solo sources are never grouped.
  const SOLO_SOURCES = new Set(['manual', 'voice', 'ai-voice']);
  type LedgerItem =
    | { kind: 'single'; note: PatientNote }
    | { kind: 'group'; key: string; source: string; latest: PatientNote; notes: PatientNote[] };

  const items: LedgerItem[] = useMemo(() => {
    const singles: LedgerItem[] = [];
    const groupMap = new Map<string, PatientNote[]>();
    const order: string[] = [];
    for (const n of filtered) {
      if (SOLO_SOURCES.has(n.source) || !n.source_ref_id) {
        singles.push({ kind: 'single', note: n });
        continue;
      }
      const k = `${n.source}|${n.source_ref_id}`;
      if (!groupMap.has(k)) { groupMap.set(k, []); order.push(k); }
      groupMap.get(k)!.push(n);
    }
    const groups: LedgerItem[] = order.map((k) => {
      const arr = groupMap.get(k)!.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
      return { kind: 'group', key: k, source: arr[0].source, latest: arr[0], notes: arr };
    });
    return [...singles, ...groups].sort((a, b) => {
      const ta = a.kind === 'single' ? a.note.created_at : a.latest.created_at;
      const tb = b.kind === 'single' ? b.note.created_at : b.latest.created_at;
      return +new Date(tb) - +new Date(ta);
    });
  }, [filtered]);

  // In a named section the chips describe that section only.
  const sectionNotes = useMemo(() => notes
    .filter(n => (onlyPeopleWritten ? PEOPLE_WRITTEN.has(n.source) : true))
    .filter(n => (onlyAutomatic ? !PEOPLE_WRITTEN.has(n.source) : true)),
    [notes, onlyPeopleWritten, onlyAutomatic]);
  const sources = Array.from(new Set(sectionNotes.map(n => n.source)));

  // Per-source card counts (cards, not raw rows) for the chip labels.
  const cardCountBySource = useMemo(() => {
    const map: Record<string, number> = {};
    const allItems: LedgerItem[] = (() => {
      const singles: LedgerItem[] = [];
      const groupMap = new Map<string, PatientNote[]>();
      const order: string[] = [];
      for (const n of notes) {
        if (SOLO_SOURCES.has(n.source) || !n.source_ref_id) { singles.push({ kind: 'single', note: n }); continue; }
        const k = `${n.source}|${n.source_ref_id}`;
        if (!groupMap.has(k)) { groupMap.set(k, []); order.push(k); }
        groupMap.get(k)!.push(n);
      }
      const groups: LedgerItem[] = order.map((k) => {
        const arr = groupMap.get(k)!;
        return { kind: 'group', key: k, source: arr[0].source, latest: arr[0], notes: arr };
      });
      return [...singles, ...groups];
    })();
    for (const it of allItems) {
      const s = it.kind === 'single' ? it.note.source : it.source;
      map[s] = (map[s] || 0) + 1;
    }
    return map;
  }, [notes]);

  return (
    <div className="space-y-3">
      {!embedded && (
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-primary" /> Patient Ledger
          </h2>
          <span className="text-[10px] text-muted-foreground">{notes.length} entries</span>
        </div>
      )}

      {embedded && !sectioned && (
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <ScrollText className="w-3.5 h-3.5 text-primary" /> Reconciliation Ledger
            <span className="text-[10px] text-muted-foreground font-normal">· {filtered.length} of {notes.length}</span>
          </h3>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="text-[10px] text-primary hover:underline flex items-center gap-0.5"
          >
            Show all <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Compose — the automatic trail is written by the app, never typed into. */}
      {!onlyAutomatic && (
      <Card>
        <CardContent className="p-3 space-y-2">
          <Textarea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={embedded ? 'Add a remark visible to the care team…' : 'Add a note (visible to the care team)…'}
            className="text-xs"
          />
          <div className="flex items-center justify-end">
            <Button size="sm" className="h-7 text-xs gap-1" onClick={addNote} disabled={saving || !body.trim()}>
              <Plus className="w-3 h-3" /> {saving ? 'Adding…' : 'Add note'}
            </Button>
          </div>
        </CardContent>
      </Card>
      )}

      {/* Filters */}
      <div className="flex gap-1 flex-wrap items-center">
        {/* Date range */}
        <div className="flex gap-0.5 mr-1">
          {(['today', '7d', 'all'] as DateFilter[]).map(d => (
            <Button
              key={d}
              size="sm"
              variant={dateFilter === d ? 'default' : 'outline'}
              className="h-6 text-[10px] px-2"
              onClick={() => setDateFilter(d)}
            >
              {d === 'today' ? 'Today' : d === '7d' ? '7d' : 'All'}
            </Button>
          ))}
        </div>
        {/* Source */}
        {sources.length > 1 && (
          <>
            <Button size="sm" variant={filter === 'all' ? 'default' : 'outline'} className="h-6 text-[10px] px-2" onClick={() => setFilter('all')}>
              All ({items.length})
            </Button>
            {sources.map(s => {
              const meta = SOURCE_META[s] || SOURCE_META.manual;
              const count = cardCountBySource[s] || 0;
              return (
                <Button key={s} size="sm" variant={filter === s ? 'default' : 'outline'} className="h-6 text-[10px] px-2 gap-1" onClick={() => setFilter(s)}>
                  <meta.Icon className="w-3 h-3" /> {meta.label} ({count})
                </Button>
              );
            })}
          </>
        )}
      </div>

      {/* Stream */}
      {loading ? (
        <p className="text-xs text-muted-foreground animate-pulse">Loading ledger…</p>
      ) : items.length === 0 ? (
        <Card><CardContent className="p-6 text-center text-xs text-muted-foreground">No entries yet for this filter.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {items.map((it) => {
            if (it.kind === 'group') {
              return (
                <LedgerGroupCard
                  key={it.key}
                  group={it}
                  authors={authors}
                  currentUserId={user?.id ?? null}
                />
              );
            }
            const n = it.note;
            const meta = SOURCE_META[n.source] || SOURCE_META.manual;
            const tagArr = Array.isArray(n.tags) ? n.tags : [];
            const tagObj = (!Array.isArray(n.tags) && n.tags && typeof n.tags === 'object') ? n.tags as Record<string, unknown> : null;
            const teeth: string[] = tagObj && Array.isArray(tagObj.teeth) ? (tagObj.teeth as unknown[]).map(String) : [];
            const codes: string[] = tagObj && Array.isArray(tagObj.codes) ? (tagObj.codes as unknown[]).map(String) : [];
            const severity: string | null = tagObj && typeof tagObj.severity === 'string' ? (tagObj.severity as string) : null;
            const audioPath: string | null = tagObj && typeof tagObj.audio_path === 'string' ? (tagObj.audio_path as string) : null;
            const audioAssetId: string | null = tagObj && typeof tagObj.audio_asset_id === 'string' ? (tagObj.audio_asset_id as string) : null;
            const canDelete = isAdmin || n.author_id === user?.id;
            const authorName = n.author_id ? (authors[n.author_id] || 'Unknown') : 'System';
            const isMine = n.author_id === user?.id;
            return (
              <div key={n.id} className="border rounded-lg p-3 space-y-1.5 bg-card">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={`text-[9px] gap-1 ${meta.color}`}>
                      <meta.Icon className="w-2.5 h-2.5" /> {meta.label}
                    </Badge>
                    {severity && (
                      <Badge variant="outline" className="text-[9px] capitalize">{severity}</Badge>
                    )}
                    {codes.map((c, i) => (
                      <Badge key={`c${i}`} variant="secondary" className="text-[9px] font-mono">{c}</Badge>
                    ))}
                    {tagArr.map((t: any, i: number) => (
                      <Badge key={i} variant="outline" className="text-[9px]">
                        {typeof t === 'string' ? t : (t?.label ?? JSON.stringify(t))}
                      </Badge>
                    ))}
                    {n.is_edited && <Badge variant="secondary" className="text-[9px]">Edited</Badge>}
                  </div>
                  {canDelete && n.source === 'manual' && (
                    <Button variant="ghost" size="icon" className="h-5 w-5 text-destructive" onClick={() => deleteNote(n.id)}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  )}
                </div>
                <p className="text-xs whitespace-pre-wrap leading-relaxed">{n.body}</p>
                {teeth.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {teeth.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center justify-center min-w-[26px] px-1 h-5 rounded border border-border bg-muted/40 text-[10px] font-mono"
                        title={`Tooth ${t}`}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                {(audioPath || audioAssetId) && (
                  <LedgerAudioPlayer path={audioPath} />
                )}
                <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <User className="w-2.5 h-2.5" />
                    <span className={isMine ? 'font-medium text-foreground' : ''}>
                      {isMine ? 'You' : authorName}
                    </span>
                  </span>
                  <span>·</span>
                  <span>{format(new Date(n.created_at), 'dd/MM/yyyy HH:mm')}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {embedded && notes.length >= limit && !expanded && (
        <Button size="sm" variant="ghost" className="text-[10px] h-7 w-full" onClick={() => setExpanded(true)}>
          Show more recent entries…
        </Button>
      )}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => { if (!o) setDeleteId(null); }}
        title="Delete Note?"
        description="This note will be permanently removed."
        confirmLabel="Delete"
        destructive
        onConfirm={doDeleteNote}
      />
    </div>
  );
}

/** Inline audio player for ledger rows that have an attached audio asset. */
function LedgerAudioPlayer({ path }: { path: string | null }) {
  const url = useAssetUrl(path || undefined);
  if (!path) return null;
  if (!url) {
    return <p className="text-[10px] text-muted-foreground italic">Loading audio…</p>;
  }
  return (
    <div className="flex items-center gap-2 pt-0.5">
      <Mic className="w-3 h-3 text-destructive shrink-0" />
      <audio src={url} controls className="h-7 max-w-full" />
    </div>
  );
}

// ----------------------------------------------------------------------------
// LedgerGroupCard — renders one card for an entity (e.g. one procedure_record)
// with an inner vertical timeline of all its state-change rows.
// ----------------------------------------------------------------------------
function LedgerGroupCard({
  group,
  authors,
  currentUserId,
}: {
  group: { source: string; latest: PatientNote; notes: PatientNote[] };
  authors: Record<string, string>;
  currentUserId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const meta = SOURCE_META[group.source] || SOURCE_META.manual;
  const latest = group.latest;
  const total = group.notes.length;

  // Pull shared metadata off the latest row (teeth, codes, severity, entity label).
  const tagObj = (!Array.isArray(latest.tags) && latest.tags && typeof latest.tags === 'object')
    ? latest.tags as Record<string, unknown> : null;
  const teeth: string[] = tagObj && Array.isArray(tagObj.teeth) ? (tagObj.teeth as unknown[]).map(String) : [];
  const codes: string[] = tagObj && Array.isArray(tagObj.codes) ? (tagObj.codes as unknown[]).map(String) : [];
  const severity: string | null = tagObj && typeof tagObj.severity === 'string' ? (tagObj.severity as string) : null;

  // Derive an entity headline from the latest body, e.g. take the part after a colon.
  // Falls back to the raw body when no colon is present.
  const entityLabel = (() => {
    const m = latest.body.match(/:\s*(.+)$/);
    return (m ? m[1] : latest.body).slice(0, 80);
  })();

  // Status badge derived from latest body (e.g. "planned → in_progress").
  const statusToken = (() => {
    const m = latest.body.match(/(planned|in_progress|completed|cancelled|paid|overdue|signed|approved|rejected|sent|draft|void)/i);
    return m ? m[1].toLowerCase() : null;
  })();

  return (
    <div className="border rounded-lg bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full text-left p-3 hover:bg-muted/40 transition"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className={`text-[9px] gap-1 ${meta.color}`}>
              <meta.Icon className="w-2.5 h-2.5" /> {meta.label}
            </Badge>
            {statusToken && (
              <Badge variant="outline" className="text-[9px] capitalize">{statusToken.replace(/_/g, ' ')}</Badge>
            )}
            {severity && <Badge variant="outline" className="text-[9px] capitalize">{severity}</Badge>}
            {codes.map((c, i) => (
              <Badge key={`c${i}`} variant="secondary" className="text-[9px] font-mono">{c}</Badge>
            ))}
            <Badge variant="secondary" className="text-[9px] gap-1">
              <Clock className="w-2.5 h-2.5" /> {total} events
            </Badge>
          </div>
          {open ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}
        </div>
        <p className="text-xs mt-1.5 font-medium">{entityLabel}</p>
        {teeth.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1.5">
            {teeth.map((t) => (
              <span
                key={t}
                className="inline-flex items-center justify-center min-w-[26px] px-1 h-5 rounded border border-border bg-muted/40 text-[10px] font-mono"
                title={`Tooth ${t}`}
              >
                {t}
              </span>
            ))}
          </div>
        )}
        <p className="text-[10px] text-muted-foreground mt-1.5">
          Latest {format(new Date(latest.created_at), 'dd/MM/yyyy HH:mm')}
        </p>
      </button>
      {open && (
        <div className="border-t bg-muted/20 px-3 py-2">
          <ol className="relative space-y-2 pl-4 before:absolute before:left-1 before:top-1 before:bottom-1 before:w-px before:bg-border">
            {group.notes.map((n) => {
              const authorName = n.author_id ? (authors[n.author_id] || 'Unknown') : 'System';
              const isMine = n.author_id === currentUserId;
              return (
                <li key={n.id} className="relative">
                  <span className="absolute -left-3 top-1 w-2 h-2 rounded-full bg-primary ring-2 ring-background" />
                  <p className="text-xs whitespace-pre-wrap leading-snug">{n.body}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    <User className="inline w-2.5 h-2.5 mr-0.5" />
                    <span className={isMine ? 'font-medium text-foreground' : ''}>{isMine ? 'You' : authorName}</span>
                    {' · '}{format(new Date(n.created_at), 'dd/MM/yyyy HH:mm')}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
