/**
 * DelegationBar — one strip that shows who a piece of work is currently with,
 * and lets the receiver accept it, mark it done or hand it back.
 *
 * It reads and writes ONE record (public.delegations) through src/lib/delegation,
 * so there is never a second "assignee" field to keep in step. Handing work
 * over never grants access; the database refusal is shown word for word.
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2, UserCheck, Undo2, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { formatProjectDateTime } from '@/lib/format';
import HandOverButton from '@/components/delegation/HandOverButton';
import {
  decideDelegation, loadDelegation, type DelegationEntity, type DelegationRow,
} from '@/lib/delegation';

interface Props {
  entityType: DelegationEntity;
  entityId: string;
  patientId: string;
  /** What the other side sees named in their notification. */
  subject: string;
  className?: string;
}

const STATUS_LABEL: Record<string, string> = {
  open: 'Waiting to be picked up',
  accepted: 'Being worked on',
  declined: 'Handed back',
};

export default function DelegationBar({ entityType, entityId, patientId, subject, className }: Props) {
  const { user } = useAuth();
  const [row, setRow] = useState<DelegationRow | null>(null);
  const [who, setWho] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!entityId) return;
    const found = await loadDelegation(entityType, entityId);
    setRow(found);
    if (found) {
      const { data } = await supabase
        .from('profiles')
        .select('display_name, email')
        .eq('user_id', found.assigned_to)
        .maybeSingle();
      setWho((data as any)?.display_name || (data as any)?.email || 'someone');
    } else {
      setWho('');
    }
  }, [entityType, entityId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const decide = async (status: 'accepted' | 'done' | 'declined') => {
    if (!row || !user) return;
    setBusy(true);
    const { error } = await decideDelegation({ row, status, actorUserId: user.id, subject });
    setBusy(false);
    if (error) { toast.error(error); return; }
    toast.success(
      status === 'declined' ? 'Handed back — they have been told'
        : status === 'done' ? 'Marked done — they have been told'
        : 'Accepted — it is on your plate',
    );
    void refresh();
  };

  const isReceiver = !!row && row.assigned_to === user?.id;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className ?? ''}`}>
      {row ? (
        <>
          <Badge variant="outline" className="gap-1 text-[10px]">
            <UserCheck className="h-3 w-3" />
            {isReceiver ? 'With you' : `With ${who}`}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {STATUS_LABEL[row.status] ?? row.status}
            {row.due_at ? ` · due ${formatProjectDateTime(new Date(row.due_at))}` : ''}
          </span>
          {isReceiver && row.status !== 'declined' && (
            <div className="flex items-center gap-1">
              {row.status === 'open' && (
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => decide('accepted')}>
                  {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Accept'}
                </Button>
              )}
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => decide('done')}>
                <CheckCircle2 className="h-3 w-3 mr-1" /> Done
              </Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" disabled={busy} onClick={() => decide('declined')}>
                <Undo2 className="h-3 w-3 mr-1" /> Hand back
              </Button>
            </div>
          )}
        </>
      ) : null}
      <HandOverButton
        entityType={entityType}
        entityId={entityId}
        patientId={patientId}
        subject={subject}
        onDone={refresh}
      />
    </div>
  );
}
