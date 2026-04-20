/**
 * AlignerManageWidget — open an active treatment to confirm/backtrack/fast-track,
 * re-tag the team, send messages, or attach assets — without leaving the hub.
 *
 * Tabs:
 *   - Schedule: per-row Confirm / Backtrack (–1) / Fast-track (+1) / pick date
 *   - Team:     re-tag primary doctor, designer, secondary team
 *   - Messages: open a thread tagged with this treatment
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2, CheckCircle2, ChevronLeft, ChevronRight, MessageSquare, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import AlignerProgressRing from '@/components/aligner/AlignerProgressRing';
import { confirmChangeDoctor, getTreatment, listChanges, listActiveTreatments, updateTeam,
  type AlignerChange, type AlignerTreatment } from '@/services/aligner';
import { loadAssignableProfiles, type AssigneeOption } from '@/lib/assignee-options';
import { useAuth } from '@/hooks/useAuth';
import { useUserScope } from '@/hooks/useUserScope';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { WidgetProps } from '@/lib/intent-registry';

export default function AlignerManageWidget({ entities = {}, onDone }: WidgetProps) {
  const e = entities as Record<string, unknown>;
  const { user } = useAuth();
  const { isAdmin } = useUserScope();

  const [loading, setLoading] = useState(true);
  const [treatment, setTreatment] = useState<AlignerTreatment | null>(null);
  const [changes, setChanges] = useState<AlignerChange[]>([]);
  const [profiles, setProfiles] = useState<AssigneeOption[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [savingTeam, setSavingTeam] = useState(false);
  const [messageBody, setMessageBody] = useState('');
  const [sending, setSending] = useState(false);

  // Team form state
  const [primaryDoctor, setPrimaryDoctor] = useState('');
  const [designer, setDesigner] = useState('');
  const [secondary, setSecondary] = useState<string[]>([]);

  const load = async (treatmentId?: string) => {
    setLoading(true);
    try {
      let t: AlignerTreatment | null = null;
      if (treatmentId) {
        t = await getTreatment(treatmentId);
      } else if (e.patient_id) {
        const list = await listActiveTreatments(String(e.patient_id));
        t = list[0] ?? null;
      }
      setTreatment(t);
      if (t) {
        const c = await listChanges(t.id);
        setChanges(c);
        setPrimaryDoctor(t.primary_doctor_id ?? '');
        setDesigner(t.assigned_designer_id ?? '');
        setSecondary(t.secondary_user_ids ?? []);
      }
    } finally { setLoading(false); }
  };

  useEffect(() => { load(typeof e.treatment_id === 'string' ? e.treatment_id : undefined); /* eslint-disable-next-line */ }, []);
  useEffect(() => { loadAssignableProfiles(user?.id, isAdmin).then(setProfiles).catch(() => setProfiles([])); }, [user?.id, isAdmin]);

  const profileLabel = (id: string) => {
    const p = profiles.find((x) => x.user_id === id);
    return p?.display_name || p?.email || id.slice(0, 8);
  };

  const onConfirm = async (n: number, dateStr?: string) => {
    if (!treatment) return;
    setBusy(n);
    try {
      const on = dateStr || new Date().toISOString().slice(0, 10);
      await confirmChangeDoctor(treatment.id, n, on);
      toast.success(`Aligner #${n} confirmed`);
      await load(treatment.id);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed'); }
    finally { setBusy(null); }
  };

  const onSaveTeam = async () => {
    if (!treatment) return;
    setSavingTeam(true);
    try {
      const updated = await updateTeam(treatment.id, {
        primary_doctor_id: primaryDoctor || null,
        assigned_designer_id: designer || null,
        secondary_user_ids: secondary,
      });
      setTreatment(updated);
      toast.success('Team updated');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed'); }
    finally { setSavingTeam(false); }
  };

  const onSendMessage = async () => {
    if (!treatment || !messageBody.trim()) return;
    setSending(true);
    try {
      const recipients = Array.from(new Set([
        treatment.primary_doctor_id, treatment.assigned_designer_id, ...(treatment.secondary_user_ids ?? []),
      ].filter((x): x is string => !!x && x !== user?.id)));
      const subject = `Aligner #${treatment.current_aligner_number}/${treatment.total_aligners}`;
      const { error } = await supabase.from('communications').insert({
        sender_id: user?.id ?? '', sender_name: user?.email ?? 'User',
        case_id: treatment.patient_id,
        subject, message: messageBody, content: messageBody,
        recipient_ids: recipients,
        related_id: treatment.id, related_type: 'aligner_treatment',
        type: 'internal',
      } as never);
      if (error) throw error;
      toast.success('Message sent to team');
      setMessageBody('');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed'); }
    finally { setSending(false); }
  };

  const nextDue = useMemo(() => changes.find((c) => !c.confirmed_at) ?? null, [changes]);

  if (loading) return <div className="flex items-center justify-center py-8 text-muted-foreground">
    <Loader2 className="h-4 w-4 animate-spin mr-2" />Loading…</div>;
  if (!treatment) return <p className="text-sm text-muted-foreground">No active aligner treatment found. Start one from the hub.</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <AlignerProgressRing
          current={treatment.current_aligner_number}
          total={treatment.total_aligners}
          label={treatment.arch}
          tone={nextDue && nextDue.due_date < new Date().toISOString().slice(0, 10) ? 'destructive' : 'primary'}
        />
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <Badge variant="outline">{treatment.status}</Badge>
            <Badge variant="secondary">Every {treatment.days_per_aligner}d</Badge>
            {nextDue && <span className="text-xs text-muted-foreground">Next due: {nextDue.due_date}</span>}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Started {treatment.start_date} · Source {treatment.source}
          </p>
        </div>
      </div>

      <Tabs defaultValue="schedule">
        <TabsList>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="messages">Messages</TabsTrigger>
        </TabsList>

        {/* SCHEDULE */}
        <TabsContent value="schedule">
          <Card><CardContent className="p-0 max-h-[50vh] overflow-auto">
            <ul className="divide-y">
              {changes.map((c) => {
                const today = new Date().toISOString().slice(0, 10);
                const overdue = !c.confirmed_at && c.due_date < today;
                const isCurrent = c.aligner_number === treatment.current_aligner_number;
                const allowed = Math.abs(c.aligner_number - treatment.current_aligner_number) <= 2;
                return (
                  <li key={c.id} className={`flex items-center gap-3 px-3 py-2 ${isCurrent ? 'bg-accent/40' : ''}`}>
                    <div className="w-12 text-sm font-mono">#{c.aligner_number}</div>
                    <div className="flex-1 text-sm">
                      <span className={overdue ? 'text-destructive font-medium' : ''}>{c.due_date}</span>
                      {c.confirmed_at && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          ✓ {new Date(c.confirmed_at).toISOString().slice(0, 10)} via {c.confirmed_via ?? '—'}
                        </span>
                      )}
                      {c.photo_url && (
                        <a href={c.photo_url} target="_blank" rel="noopener noreferrer" className="ml-2 text-xs underline">photo</a>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="outline" disabled={busy === c.aligner_number || !allowed || c.aligner_number !== treatment.current_aligner_number - 1}
                        onClick={() => onConfirm(c.aligner_number)} title="Backtrack to this aligner">
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" disabled={busy === c.aligner_number || !!c.confirmed_at || !allowed}
                        onClick={() => onConfirm(c.aligner_number)}>
                        {busy === c.aligner_number ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        <span className="ml-1 text-xs">Confirm</span>
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy === c.aligner_number || !allowed || c.aligner_number !== treatment.current_aligner_number + 1}
                        onClick={() => onConfirm(c.aligner_number)} title="Fast-track to this aligner">
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent></Card>
          <p className="text-xs text-muted-foreground mt-2">
            Backtrack/fast-track allowed within ±2 of the current aligner. Future due dates auto-rebase from the confirmed date.
          </p>
        </TabsContent>

        {/* TEAM */}
        <TabsContent value="team">
          <Card><CardContent className="p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Primary doctor</Label>
                <Select value={primaryDoctor || 'none'} onValueChange={(v) => setPrimaryDoctor(v === 'none' ? '' : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— none —</SelectItem>
                    {profiles.map((p) => (
                      <SelectItem key={p.user_id} value={p.user_id}>{p.display_name || p.email || p.user_id.slice(0, 8)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Assigned designer</Label>
                <Select value={designer || 'none'} onValueChange={(v) => setDesigner(v === 'none' ? '' : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— none —</SelectItem>
                    {profiles.map((p) => (
                      <SelectItem key={p.user_id} value={p.user_id}>{p.display_name || p.email || p.user_id.slice(0, 8)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs">Secondary team</Label>
              <Select value="" onValueChange={(v) => v && !secondary.includes(v) && setSecondary([...secondary, v])}>
                <SelectTrigger><SelectValue placeholder="Add team member" /></SelectTrigger>
                <SelectContent>
                  {profiles.filter((p) => p.user_id !== primaryDoctor && !secondary.includes(p.user_id)).map((p) => (
                    <SelectItem key={p.user_id} value={p.user_id}>{p.display_name || p.email || p.user_id.slice(0, 8)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {secondary.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {secondary.map((id) => (
                    <Badge key={id} variant="secondary" className="gap-1">
                      {profileLabel(id)}
                      <button onClick={() => setSecondary(secondary.filter((x) => x !== id))}>×</button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            <Button onClick={onSaveTeam} disabled={savingTeam}>
              {savingTeam ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Save team
            </Button>
          </CardContent></Card>
        </TabsContent>

        {/* MESSAGES */}
        <TabsContent value="messages">
          <Card><CardContent className="p-4 space-y-3">
            <Label className="text-xs">Send message about this aligner treatment</Label>
            <Textarea value={messageBody} onChange={(ev) => setMessageBody(ev.target.value)}
              placeholder="Quick update or question for the team…" rows={4} />
            <div className="flex justify-end">
              <Button onClick={onSendMessage} disabled={sending || !messageBody.trim()}>
                {sending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <MessageSquare className="h-4 w-4 mr-2" />}
                Send to team
              </Button>
            </div>
          </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
