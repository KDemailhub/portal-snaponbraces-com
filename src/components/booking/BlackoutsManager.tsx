/**
 * BlackoutsManager — provider-scoped availability_blocks CRUD.
 * RLS: provider self-write (or admin/coordinator/customer_agent for any provider via existing policies).
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus, Trash2, Ban, Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';

interface Block {
  id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
}

export default function BlackoutsManager({ providerUserId }: { providerUserId?: string }) {
  const { user } = useAuth();
  const target = providerUserId || user?.id || null;
  const [rows, setRows] = useState<Block[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [reason, setReason] = useState('');

  const load = async () => {
    if (!target) return;
    setLoading(true);
    const { data } = await supabase.from('availability_blocks')
      .select('id, starts_at, ends_at, reason')
      .eq('provider_user_id', target)
      .gte('ends_at', new Date(Date.now() - 86_400_000).toISOString())
      .order('starts_at')
      .limit(100);
    setRows((data as any) || []);
    setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [target]);

  const add = async () => {
    if (!target || !start || !end) return;
    if (new Date(end) <= new Date(start)) { toast.error('End must be after start'); return; }
    const { error } = await supabase.from('availability_blocks').insert({
      provider_user_id: target,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(end).toISOString(),
      reason: reason || null,
      created_by: user?.id,
    } as any);
    if (error) { toast.error(error.message); return; }
    toast.success('Time blocked');
    setAdding(false); setStart(''); setEnd(''); setReason('');
    load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from('availability_blocks').delete().eq('id', id);
    if (error) { toast.error(error.message); return; }
    load();
  };

  return (
    <Card>
      <CardHeader className="pb-2 flex-row items-center justify-between">
        <CardTitle className="text-base flex items-center gap-2">
          <Ban className="w-4 h-4" /> Blocked time
        </CardTitle>
        <Button size="sm" variant="outline" onClick={() => setAdding(v => !v)}>
          <Plus className="w-3.5 h-3.5 mr-1" /> Block time
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {adding && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2 border rounded bg-muted/30">
            <div>
              <Label className="text-xs">Start</Label>
              <Input type="datetime-local" value={start} onChange={e => setStart(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">End</Label>
              <Input type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Reason (optional)</Label>
              <Input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Lunch, Surgery" />
            </div>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setAdding(false)}>Cancel</Button>
              <Button size="sm" onClick={add}>Save</Button>
            </div>
          </div>
        )}
        {loading ? (
          <div className="py-4 flex items-center justify-center text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /></div>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">No upcoming blocks. Patients can book any open slot in your working hours.</p>
        ) : rows.map(b => (
          <div key={b.id} className="flex items-center justify-between text-sm border rounded p-2">
            <div>
              <div className="font-medium">
                {format(new Date(b.starts_at), 'EEE d MMM HH:mm')} → {format(new Date(b.ends_at), 'HH:mm')}
              </div>
              {b.reason && <div className="text-xs text-muted-foreground">{b.reason}</div>}
            </div>
            <Button size="sm" variant="ghost" onClick={() => remove(b.id)}>
              <Trash2 className="w-3.5 h-3.5 text-destructive" />
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
