import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { getMessageEmailStatus } from '@/lib/email-recovery.functions';

export default function MessageEmailStatus({ id }: { id: string }) {
  const { user } = useAuth();
  const load = useServerFn(getMessageEmailStatus);
  const query = useQuery({ queryKey: ['message-email-status', user?.id, id], queryFn: () => load({ data: { id } }), enabled: !!user, refetchInterval: 30000, refetchOnWindowFocus: true });
  if (query.isError) return <p className="text-xs">Email status unavailable — your message is saved.</p>;
  if (!query.data) return <p className="text-xs">Checking email status…</p>;
  const s = query.data;
  if (!s.total) return <p className="text-xs">Message saved · Email status not recorded</p>;
  return <p className="text-xs" role="status">Email: {s.accepted}/{s.total} accepted for sending{s.failed ? ` · ${s.failed} failed or blocked — admin review needed` : ''}{s.pending ? ` · ${s.pending} awaiting outcome` : ''}{s.dismissed ? ` · ${s.dismissed} dismissed by admin` : ''}. Inbox delivery is not confirmed.</p>;
}
