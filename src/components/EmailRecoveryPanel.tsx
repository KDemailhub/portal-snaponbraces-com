import { getRouteApi } from '@tanstack/react-router';
import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listEmailRecovery, actOnEmailRecovery } from '@/lib/email-recovery.functions';
import { canDismissEmail, canRetryEmail, emailFailureReason, recoveryMeta, retryBlockedReason, updateEmailSelection } from '@/lib/email-recovery';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';
import { format } from 'date-fns';

export default function EmailRecoveryPanel() {
  const { user } = useAuth();
  const load = useServerFn(listEmailRecovery);
  const act = useServerFn(actOnEmailRecovery);
  const cache = useQueryClient();
  const route = getRouteApi('/_shell/notification-settings');
  const { emailPage } = route.useSearch();
  const navigate = route.useNavigate();
  const page = Math.max(0, emailPage || 0);
  const setPage = (next: number) => void navigate({ search: { tab: 'undelivered', emailPage: next } });
  const [selected, setSelected] = useState<string[]>([]);
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['email-recovery', user?.id, page], queryFn: () => load({ data: { page } }), refetchInterval: 30000 });
  const mutation = useMutation({ mutationFn: act, onSuccess: (outcomes) => {
    toast.info(outcomes.map(r => r.outcome).join(', '));
    setSelected([]);
    void cache.invalidateQueries({ queryKey: ['email-recovery'] });
    void cache.invalidateQueries({ queryKey: ['message-email-status'] });
  }, onError: () => { toast.error('Could not finish this action. Refresh the list and check its status before trying again.'); void query.refetch(); } });
  const rows = query.data?.rows || [];
  const pageIds = rows.map((row) => row.id);
  const allOnPageSelected = rows.length > 0 && selected.length === rows.length;
  const someOnPageSelected = selected.length > 0 && !allOnPageSelected;
  const choose = (targetId: string | null, checked: boolean, range: boolean) => {
    setSelected((current) => updateEmailSelection(current, pageIds, range ? selectionAnchor : null, targetId, checked));
    if (targetId && !range) setSelectionAnchor(targetId);
  };
  const run = (ids: string[], action: 'resend' | 'dismiss') => {
    if (!ids.length) return;
    if (action === 'dismiss' && !window.confirm('Dismiss these email failures? The messages and delivery history will stay saved.')) return;
    mutation.mutate({ data: { ids, action } });
  };
  return <Card id="undelivered-emails">
    <CardHeader><CardTitle>Undelivered notification emails</CardTitle></CardHeader>
    <CardContent className="space-y-4 min-w-0">
      <p className="text-sm text-muted-foreground">Review failed email copies here. Messages stay saved in the app. Resend only retries known failures, never accepted sends or blocked addresses. Older failures without safe matching details are review-only.</p>
      {query.isError && <p role="alert">Email status could not be loaded. <Button variant="outline" onClick={() => void query.refetch()}>Try again</Button></p>}
      {query.isPending && <p>Checking email status…</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={mutation.isPending || !selected.length} onClick={() => run(selected, 'resend')}>Resend selected</Button>
        <Button variant="outline" disabled={mutation.isPending || !selected.length} onClick={() => run(selected, 'dismiss')}>Dismiss selected</Button>
        <Button variant="outline" disabled={mutation.isPending || !rows.some(r => canRetryEmail(r))} onClick={() => run(rows.filter(r => canRetryEmail(r)).map(r => r.id), 'resend')}>Resend eligible on this page</Button>
        <Button variant="outline" disabled={mutation.isPending || !rows.some(r => canDismissEmail(r))} onClick={() => run(rows.filter(r => canDismissEmail(r)).map(r => r.id), 'dismiss')}>Dismiss this page</Button>
      </div>
      <p className="text-xs text-muted-foreground">{query.data?.count || 0} unresolved emails. Bulk actions cover up to 50 displayed records, not hidden pages.</p>
      {rows.length > 0 && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted/50 px-3 py-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            aria-label="Select all emails on this page"
            disabled={mutation.isPending}
            checked={allOnPageSelected}
            ref={(input) => { if (input) input.indeterminate = someOnPageSelected; }}
            onChange={(event) => choose(null, event.target.checked, false)}
          />
          Select all on this page
        </label>
        <span className="text-xs text-muted-foreground">Tip: hold Shift and choose another row to select a range.</span>
      </div>}
      {rows.map(row => <div key={row.id} className="border rounded-md p-3 space-y-2 min-w-0">
        <div className="flex gap-2 items-start"><input type="checkbox" aria-label={`Select email ${row.id}`} disabled={mutation.isPending} checked={selected.includes(row.id)} onChange={event => choose(row.id, event.target.checked, Boolean((event.nativeEvent as MouseEvent).shiftKey))} />
          <div className="min-w-0 flex-1"><p className="font-medium break-all">{row.recipient_email}</p><p className="text-sm break-words">{row.template_name.replaceAll('-', ' ')} · {row.status === 'sending' || row.status === 'retrying' ? 'Outcome pending — do not resend' : row.status}</p></div>
        </div>
        <p className="text-sm">{emailFailureReason(row.error_message)}</p>
        <p className="text-xs text-muted-foreground">{format(new Date(row.created_at), 'dd/MM/yyyy HH:mm')} · {recoveryMeta(row.metadata)?.attempts || 1} attempt(s)</p>
        {row.error_message && <details><summary className="cursor-pointer text-sm">Technical details</summary><p className="text-xs whitespace-pre-wrap break-all mt-2">{row.error_message}</p></details>}
        <div className="flex flex-wrap gap-2"><Button size="sm" disabled={mutation.isPending || !canRetryEmail(row)} onClick={() => run([row.id], 'resend')}>Resend email</Button><Button size="sm" variant="outline" disabled={mutation.isPending || !canDismissEmail(row)} onClick={() => run([row.id], 'dismiss')}>Dismiss</Button></div>
        {!canRetryEmail(row) && <p className="text-xs text-muted-foreground">{retryBlockedReason(row)}</p>}
      </div>)}
      {!query.isPending && !query.isError && !rows.length && <p>No unresolved email failures on this page.</p>}
      <div className="flex flex-wrap items-center gap-2"><Button variant="outline" disabled={!page || mutation.isPending} onClick={() => { setSelected([]); setSelectionAnchor(null); setPage(page - 1); }}>Previous page</Button><span className="text-sm">Page {page + 1}</span><Button variant="outline" disabled={mutation.isPending || (page + 1) * 50 >= (query.data?.count || 0)} onClick={() => { setSelected([]); setSelectionAnchor(null); setPage(page + 1); }}>Next page</Button></div>
    </CardContent>
  </Card>;
}
