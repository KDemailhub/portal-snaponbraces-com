/**
 * PatientNotesLedger — unified, descending stream of every note attached to
 * a patient/project. Combines:
 *   • Manual notes (source = 'manual') the user types here.
 *   • Auto-generated entries written by DB triggers when a finding,
 *     procedure, consent, invoice or receipt is created / status-changed.
 *
 * The ledger is intentionally read-mostly: the DB is the single source of
 * truth. Users can add new manual notes inline; admins/authors can soft-
 * delete their own. Each row carries a `tags` jsonb badge strip and a
 * source-coloured chip so cross-module activity is scannable at a glance.
 */
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ScrollText, Plus, Trash2, Stethoscope, ClipboardList, FileSignature, Receipt, CreditCard, Pencil } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';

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
  manual:    { label: 'Note',      color: 'bg-muted text-foreground',                        Icon: Pencil },
  finding:   { label: 'Finding',   color: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', Icon: Stethoscope },
  procedure: { label: 'Procedure', color: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',   Icon: ClipboardList },
  consent:   { label: 'Consent',   color: 'bg-purple-500/15 text-purple-700 dark:text-purple-300', Icon: FileSignature },
  invoice:   { label: 'Invoice',   color: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', Icon: Receipt },
  receipt:   { label: 'Receipt',   color: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',   Icon: CreditCard },
};

interface Props {
  patientId: string;
}

export default function PatientNotesLedger({ patientId }: Props) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const [notes, setNotes] = useState<PatientNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<string>('all');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('patient_notes')
      .select('id, patient_id, source, source_ref_id, body, tags, author_id, is_edited, created_at')
      .eq('patient_id', patientId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) toast.error('Failed to load patient ledger');
    setNotes((data || []) as PatientNote[]);
    setLoading(false);
  }, [patientId]);

  useEffect(() => { load(); }, [load]);

  // Realtime: any insert/update/delete on this patient's notes refreshes the
  // ledger. Keeps the ledger live as triggers fire from other tabs/users.
  useEffect(() => {
    const channel = supabase
      .channel(`patient_notes_${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_notes', filter: `patient_id=eq.${patientId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [patientId, load]);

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
    // Realtime will refresh, but kick a load anyway in case the channel lags.
    load();
  };

  const deleteNote = async (id: string) => {
    if (!confirm('Delete this note?')) return;
    const { error } = await supabase.from('patient_notes').update({ is_deleted: true }).eq('id', id);
    if (error) { toast.error('Delete failed'); return; }
    setNotes(prev => prev.filter(n => n.id !== id));
  };

  const filtered = filter === 'all' ? notes : notes.filter(n => n.source === filter);
  const sources = Array.from(new Set(notes.map(n => n.source)));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <ScrollText className="w-4 h-4 text-primary" /> Patient Ledger
        </h2>
        <span className="text-[10px] text-muted-foreground">{notes.length} entries</span>
      </div>

      {/* Compose */}
      <Card>
        <CardContent className="p-3 space-y-2">
          <Textarea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a note (visible to the care team)…"
            className="text-xs"
          />
          <div className="flex items-center justify-end">
            <Button size="sm" className="h-7 text-xs gap-1" onClick={addNote} disabled={saving || !body.trim()}>
              <Plus className="w-3 h-3" /> {saving ? 'Adding…' : 'Add note'}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Source filters */}
      {sources.length > 1 && (
        <div className="flex gap-1 flex-wrap">
          <Button size="sm" variant={filter === 'all' ? 'default' : 'outline'} className="h-6 text-[10px] px-2" onClick={() => setFilter('all')}>
            All ({notes.length})
          </Button>
          {sources.map(s => {
            const meta = SOURCE_META[s] || SOURCE_META.manual;
            const count = notes.filter(n => n.source === s).length;
            return (
              <Button key={s} size="sm" variant={filter === s ? 'default' : 'outline'} className="h-6 text-[10px] px-2 gap-1" onClick={() => setFilter(s)}>
                <meta.Icon className="w-3 h-3" /> {meta.label} ({count})
              </Button>
            );
          })}
        </div>
      )}

      {/* Stream */}
      {loading ? (
        <p className="text-xs text-muted-foreground animate-pulse">Loading ledger…</p>
      ) : filtered.length === 0 ? (
        <Card><CardContent className="p-6 text-center text-xs text-muted-foreground">No entries yet for this filter.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((n) => {
            const meta = SOURCE_META[n.source] || SOURCE_META.manual;
            const tags = Array.isArray(n.tags) ? n.tags : [];
            const canDelete = isAdmin || n.author_id === user?.id;
            return (
              <div key={n.id} className="border rounded-lg p-3 space-y-1.5 bg-card">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={`text-[9px] gap-1 ${meta.color}`}>
                      <meta.Icon className="w-2.5 h-2.5" /> {meta.label}
                    </Badge>
                    {tags.map((t: any, i: number) => (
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
                <p className="text-[10px] text-muted-foreground">
                  {format(new Date(n.created_at), 'dd/MM/yyyy HH:mm')}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
