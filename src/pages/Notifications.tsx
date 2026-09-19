import PageHeader from '@/components/layout/PageHeader';
import { useEffect, useState } from 'react';
import Header from '@/components/Header';
import { useNotifications, type NotificationItem } from '@/hooks/useNotifications';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { supabase } from '@/integrations/supabase/client';
import BackButton from '@/components/BackButton';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Bell, FilePlus, RefreshCw, MessageSquare, AtSign, Receipt, AlertCircle, CheckCircle, Package } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { useNavigate } from '@/lib/router-compat';
import { RelationalChip } from '@/components/RelationalChip';
import type { EntityType } from '@/hooks/useRelationalNav';
import { useOpenLink } from '@/hooks/useOpenLink';
import { LoadMoreBar } from '@/components/ui/load-more';


function deriveEntity(link: string | null): { type: EntityType; id: string } | null {
  if (!link) return null;
  const m = link.match(/^\/patient\/([^/?#]+)/); if (m) return { type: 'patient', id: m[1] };
  const inv = link.match(/[?&]invoice=([^&#]+)/) || link.match(/^\/billing\/([^/?#]+)/);
  if (inv) return { type: 'invoice', id: inv[1] };
  const plan = link.match(/^\/plan\/([^/?#]+)/); if (plan) return { type: 'plan', id: plan[1] };
  const job = link.match(/^\/production\/job\/([^/?#]+)/); if (job) return { type: 'production_job', id: job[1] };
  const cs = link.match(/[?&]case=([^&#]+)/); if (cs) return { type: 'case', id: cs[1] };
  // The route is /work-order/:id — the old /workorder/ pattern never matched, so
  // every work-order notification rendered as plain text with no chip and no nav.
  const wo = link.match(/^\/work-?order\/([^/?#]+)/); if (wo) return { type: 'workorder', id: wo[1] };
  return null;
}

type Notification = NotificationItem;

const typeIcon = (title: string) => {
  const t = title.toLowerCase();
  if (t.includes('case') && t.includes('submit')) return <FilePlus className="w-4 h-4 text-info" />;
  if (t.includes('status')) return <RefreshCw className="w-4 h-4 text-warning" />;
  if (t.includes('remark') || t.includes('message')) return <MessageSquare className="w-4 h-4 text-success" />;
  if (t.includes('mention') || t.includes('@')) return <AtSign className="w-4 h-4 text-primary" />;
  if (t.includes('invoice')) return <Receipt className="w-4 h-4 text-info" />;
  if (t.includes('overdue')) return <AlertCircle className="w-4 h-4 text-destructive" />;
  if (t.includes('payment')) return <CheckCircle className="w-4 h-4 text-success" />;
  if (t.includes('complete') || t.includes('ready')) return <Package className="w-4 h-4 text-success" />;
  return <Bell className="w-4 h-4 text-muted-foreground" />;
};

export default function Notifications() {
  const navigate = useNavigate();
  const { openLink } = useOpenLink();
  const { user } = useAuth();
  const { can, loading: permissionsLoading } = usePermissions();
  const { notifications, loading, hasMore, loadMore, markRead, markAllRead: markAllReadCtx } = useNotifications();
  const [billingLimit, setBillingLimit] = useState(100);

  const [tab, setTab] = useState('all');
  const [billingNotifications, setBillingNotifications] = useState<NotificationItem[]>([]);
  const [billingLoading, setBillingLoading] = useState(false);
  const canViewBilling = can('invoicing', 'view');

  const markAllRead = async () => { await markAllReadCtx(); toast.success('All marked as read'); };
  const markAsRead = async (n: Notification) => {
    if (!n.is_read) await markRead(n.id);
    openLink(n.link);
  };

  // Tab filtering by link prefix + title keywords. Link prefix is the
  // authoritative signal (it matches the surface a notification routes to);
  // title regex is a fallback for templates that don't set a link.
  const matchTab = (n: Notification, t: string): boolean => {
    const link = (n.link || '').toLowerCase();
    const title = (n.title || '').toLowerCase();
    const body = (n.body || '').toLowerCase();
    switch (t) {
      case 'unread':
        return !n.is_read;
      case 'cases':
        return (
          link.startsWith('/patient/') ||
          link.startsWith('/cases') || link.startsWith('/case/') ||
          link.startsWith('/plan/') || link.startsWith('/phase/') ||
          link.startsWith('/journey/') || link.startsWith('/production') ||
          /\b(case|patient|plan|phase|procedure|appointment|consent|journey|production|lab|shipment)\b/.test(title)
        );
      case 'billing':
        return (
          link.startsWith('/billing') ||
          link.startsWith('/patient-ledger') ||
          link.startsWith('/receipts') ||
          link.startsWith('/expenses') ||
          /(invoice|receipt|payment|expense|refund|credit|bill(?:ed|ing)?)/i.test(title) ||
          /(invoice|receipt|payment|expense|refund|credit)/i.test(body)
        );
      case 'messages':
        return (
          link.includes('/messages') ||
          link.includes('/communications') ||
          link.includes('/chat') ||
          /\b(remark|mention|message|reply|chat|comment)\b/.test(title)
        );
      default:
        return true;
    }
  };

  useEffect(() => {
    if (permissionsLoading) return;
    if (!user || !canViewBilling) { setBillingNotifications([]); return; }
    let cancelled = false;
    setBillingLoading(true);
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .or([
        'link.ilike.%/billing%', 'link.ilike.%/patient-ledger%', 'link.ilike.%/receipts%', 'link.ilike.%/expenses%',
        'title.ilike.%invoice%', 'title.ilike.%receipt%', 'title.ilike.%payment%', 'title.ilike.%expense%', 'title.ilike.%refund%', 'title.ilike.%credit%', 'title.ilike.%bill%',
        'body.ilike.%invoice%', 'body.ilike.%receipt%', 'body.ilike.%payment%', 'body.ilike.%expense%', 'body.ilike.%refund%', 'body.ilike.%credit%'
      ].join(','))
      .order('created_at', { ascending: false })
      .limit(billingLimit)
      .then(({ data }) => {
        if (!cancelled) {
          setBillingNotifications((data || []) as NotificationItem[]);
          setBillingLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [user?.id, canViewBilling, permissionsLoading, billingLimit]);

  useEffect(() => {
    if (!permissionsLoading && !canViewBilling && tab === 'billing') setTab('all');
  }, [permissionsLoading, canViewBilling, tab]);

  const visibleNotifications = notifications.filter(n => canViewBilling || !matchTab(n, 'billing'));
  const sourceNotifications = tab === 'billing' ? billingNotifications : visibleNotifications;
  const filtered = sourceNotifications.filter(n => matchTab(n, tab));

  const unreadCount = visibleNotifications.filter(n => !n.is_read).length;
  const billingCount = canViewBilling ? billingNotifications.length : 0;
  const casesCount = visibleNotifications.filter(n => matchTab(n, 'cases')).length;
  const messagesCount = visibleNotifications.filter(n => matchTab(n, 'messages')).length;
  const pageLoading = loading || permissionsLoading || (tab === 'billing' && billingLoading);

  return (
    <div className="min-h-screen bg-background">
      <Header title="Notifications" leftActions={<BackButton fallback="/" />} />
      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <PageHeader
          title="Notification Center"
          description={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
          actions={<Button variant="outline" size="sm" onClick={markAllRead} className="text-xs">Mark all read</Button>}
        />

        <Tabs value={tab} onValueChange={setTab} className="mb-4">
            <TabsList className={`grid ${canViewBilling ? 'grid-cols-5' : 'grid-cols-4'} h-8`}>
            <TabsTrigger value="all" className="text-xs">All</TabsTrigger>
            <TabsTrigger value="unread" className="text-xs">Unread{unreadCount > 0 ? ` (${unreadCount})` : ''}</TabsTrigger>
            <TabsTrigger value="cases" className="text-xs">Cases{casesCount > 0 ? ` (${casesCount})` : ''}</TabsTrigger>
              {canViewBilling && <TabsTrigger value="billing" className="text-xs">Billing{billingCount > 0 ? ` (${billingCount})` : ''}</TabsTrigger>}
            <TabsTrigger value="messages" className="text-xs">Msgs{messagesCount > 0 ? ` (${messagesCount})` : ''}</TabsTrigger>
          </TabsList>
        </Tabs>

        {pageLoading ? (
          <p className="text-center py-10 text-muted-foreground text-sm">Loading...</p>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16">
            <Bell className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
            <p className="text-muted-foreground text-sm">No notifications</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map(n => {
              const ent = deriveEntity(n.link);
              return (
              <Card
                key={n.id}
                className={`cursor-pointer hover:shadow-md transition-all ${!n.is_read ? 'border-primary/30 bg-primary/5' : ''}`}
                onClick={() => markAsRead(n)}
              >
                <CardContent className="p-3 flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">{typeIcon(n.title)}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="text-xs text-muted-foreground line-clamp-2">{n.body}</p>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <p className="text-[10px] text-muted-foreground">
                        {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                      </p>
                      {ent && (
                        <div onClick={e => e.stopPropagation()}>
                          <RelationalChip type={ent.type} id={ent.id} label={ent.type} />
                        </div>
                      )}
                    </div>
                  </div>
                  {!n.is_read && <div className="w-2 h-2 rounded-full bg-primary shrink-0 mt-1.5" />}
                </CardContent>
              </Card>
              );
            })}
          </div>
        )}
        {!pageLoading && filtered.length > 0 && (
          tab === 'billing' ? (
            <LoadMoreBar
              loaded={billingNotifications.length}
              limit={billingLimit}
              onMore={() => setBillingLimit(l => l + 100)}
              label="billing alerts"
              loading={billingLoading}
            />
          ) : (
            <LoadMoreBar
              loaded={notifications.length}
              limit={hasMore ? notifications.length : notifications.length + 1}
              onMore={loadMore}
              label="notifications"
              loading={loading}
            />
          )
        )}

      </main>
    </div>
  );
}
