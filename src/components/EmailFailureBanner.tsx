import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { useRole } from '@/hooks/useRole';
import { useAuth } from '@/hooks/useAuth';
import { listEmailRecovery } from '@/lib/email-recovery.functions';

export default function EmailFailureBanner() {
  const { isAdmin } = useRole();
  const { user } = useAuth();
  const load = useServerFn(listEmailRecovery);
  const query = useQuery({ queryKey: ['email-recovery', user?.id, 0], queryFn: () => load({ data: { page: 0 } }), enabled: !!user && isAdmin, refetchInterval: 30000, refetchOnWindowFocus: true });
  if (!isAdmin || !user) return null;
  if (query.isError) return <div role="alert" className="border-b bg-destructive/10 p-2 text-sm">Email monitoring is unavailable. <Link to="/notification-settings" search={{ tab: 'undelivered' }} className="underline">Check notification emails</Link></div>;
  if (!query.data?.total) return null;
  return <div role="alert" className="border-b border-destructive/30 bg-destructive/10 p-2 sm:px-4 text-sm min-w-0">
    <strong>{query.data.total} notification email(s) need attention.</strong> {query.data.reason}{' '}
    <Link to="/notification-settings" search={{ tab: 'undelivered' }} className="underline font-medium">Review undelivered emails</Link>
  </div>;
}
