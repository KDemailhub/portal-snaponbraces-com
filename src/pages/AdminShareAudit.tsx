/**
 * AdminShareAudit — read-only ledger of public share-link views.
 * Sourced from `share_link_views` (admin-readable via RLS).
 *
 * Surfaces the A7 work: every /report, /journey, /phase, /p, /book, /snap
 * view is logged through the `get-shared-report` (or its sibling) edge fn
 * with a hashed IP, user-agent, and referrer.
 */
import { useEffect, useState } from 'react';
import Header from '@/components/Header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { supabase } from '@/integrations/supabase/client';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { ExternalLink, Search } from 'lucide-react';


interface ViewRow {
  id: string;
  token: string;
  token_type: string;
  patient_id: string | null;
  ip_hash: string | null;
  user_agent: string | null;
  referrer: string | null;
  viewed_at: string;
}

const TYPE_TABS = [
  { value: 'all',     label: 'All' },
  { value: 'report',  label: 'Reports' },
  { value: 'journey', label: 'Journeys' },
  { value: 'phase',   label: 'Phases' },
  { value: 'portal',  label: 'Portal' },
  { value: 'booking', label: 'Booking' },
  { value: 'capture', label: 'Captures' },
];

/** A price-list link issued to one named recipient (shop_links). */
interface ShopLinkRow {
  id: string;
  recipient_name: string;
  recipient_email: string | null;
  note: string | null;
  token_prefix: string;
  uses: number;
  max_uses: number;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  pin_hash: string | null;
}

export default function AdminShareAudit() {
  const [rows, setRows] = useState<ViewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [shopLinks, setShopLinks] = useState<ShopLinkRow[]>([]);
  const [shopLoading, setShopLoading] = useState(true);
  const [shopError, setShopError] = useState<string | null>(null);
  const { openPreview } = useRelationalNav();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    supabase
      .from('share_link_views')
      .select('id, token, token_type, patient_id, ip_hash, user_agent, referrer, viewed_at')
      .order('viewed_at', { ascending: false })
      .limit(500)
      .then(({ data }) => {
        if (cancelled) return;
        setRows((data || []) as ViewRow[]);
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const loadShopLinks = async () => {
    setShopLoading(true);
    // A failed read must never look like "no links issued".
    const { data, error } = await supabase
      .from('shop_links')
      .select('id, recipient_name, recipient_email, note, token_prefix, uses, max_uses, expires_at, revoked_at, created_at, pin_hash')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) { setShopError(error.message || 'read failed'); setShopLinks([]); }
    else { setShopError(null); setShopLinks((data || []) as ShopLinkRow[]); }
    setShopLoading(false);
  };

  useEffect(() => { void loadShopLinks(); }, []);

  const revokeShopLink = async (id: string) => {
    const { error } = await supabase
      .from('shop_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id);
    if (error) toast.error('This link could not be withdrawn.');
    else { toast.success('Link withdrawn'); void loadShopLinks(); }
  };

  const shopStatus = (l: ShopLinkRow) => {
    if (l.revoked_at) return { label: 'Withdrawn', tone: 'destructive' as const };
    if (new Date(l.expires_at).getTime() < Date.now()) return { label: 'Expired', tone: 'outline' as const };
    if (l.uses >= l.max_uses) return { label: 'Used up', tone: 'outline' as const };
    return { label: 'Active', tone: 'secondary' as const };
  };


  const filtered = rows.filter(r => {
    if (tab !== 'all' && r.token_type !== tab) return false;
    if (q) {
      const v = q.toLowerCase();
      if (
        !r.token.toLowerCase().includes(v) &&
        !(r.user_agent || '').toLowerCase().includes(v) &&
        !(r.referrer || '').toLowerCase().includes(v) &&
        !(r.ip_hash || '').toLowerCase().includes(v)
      ) return false;
    }
    return true;
  });

  // Counts per type for tab badges
  const counts: Record<string, number> = { all: rows.length };
  for (const r of rows) counts[r.token_type] = (counts[r.token_type] || 0) + 1;

  return (
    <div className="min-h-screen bg-background">
      <Header title="Share-Link Audit" />
      <main className="container mx-auto px-4 py-6 space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Recent public views (last 500)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Tabs value={tab} onValueChange={setTab} className="w-auto">
                <TabsList className="h-9">
                  {TYPE_TABS.map(t => (
                    <TabsTrigger key={t.value} value={t.value} className="text-xs">
                      {t.label}
                      {counts[t.value] != null && (
                        <span className="ml-1 text-muted-foreground">{counts[t.value]}</span>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <div className="relative flex-1 min-w-[180px] max-w-sm">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search token, IP hash, UA, referrer…"
                  className="pl-9 h-9 text-sm"
                  value={q}
                  onChange={e => setQ(e.target.value)}
                />
              </div>
            </div>

            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">
                No share-link views match this filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="text-left py-2 pr-3 font-medium">When</th>
                      <th className="text-left py-2 pr-3 font-medium">Type</th>
                      <th className="text-left py-2 pr-3 font-medium">Project</th>
                      <th className="text-left py-2 pr-3 font-medium">Token</th>
                      <th className="text-left py-2 pr-3 font-medium">IP (hashed)</th>
                      <th className="text-left py-2 pr-3 font-medium">Referrer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filtered.map(r => (
                      <tr key={r.id} className="hover:bg-muted/30">
                        <td className="py-1.5 pr-3 whitespace-nowrap">
                          {format(new Date(r.viewed_at), 'dd/MM/yyyy HH:mm')}
                        </td>
                        <td className="py-1.5 pr-3">
                          <Badge variant="secondary" className="text-[10px] capitalize">{r.token_type}</Badge>
                        </td>
                        <td className="py-1.5 pr-3">
                          {r.patient_id ? (
                            <button
                              className="text-primary hover:underline inline-flex items-center gap-1"
                              onClick={() => openPreview('patient', r.patient_id!)}
                            >
                              View <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="py-1.5 pr-3 font-mono text-[10px] text-muted-foreground">
                          {r.token.slice(0, 10)}…
                        </td>
                        <td className="py-1.5 pr-3 font-mono text-[10px] text-muted-foreground">
                          {r.ip_hash || '—'}
                        </td>
                        <td className="py-1.5 pr-3 text-muted-foreground truncate max-w-[260px]">
                          {r.referrer || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Shop price-list links — issued per recipient, so they belong in the
            same place as every other link that leaves the app. */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Shop price-list links</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {shopLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
              </div>
            ) : shopError ? (
              <p className="text-sm text-destructive py-6 text-center">
                Couldn't load shop links. Please try again.
              </p>
            ) : shopLinks.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                No shop price-list links have been issued yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="text-left py-2 pr-3 font-medium">Issued</th>
                      <th className="text-left py-2 pr-3 font-medium">Recipient</th>
                      <th className="text-left py-2 pr-3 font-medium">Note</th>
                      <th className="text-left py-2 pr-3 font-medium">Opens</th>
                      <th className="text-left py-2 pr-3 font-medium">Valid until</th>
                      <th className="text-left py-2 pr-3 font-medium">PIN</th>
                      <th className="text-left py-2 pr-3 font-medium">Status</th>
                      <th className="text-right py-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {shopLinks.map(l => {
                      const st = shopStatus(l);
                      return (
                        <tr key={l.id} className="hover:bg-muted/30">
                          <td className="py-1.5 pr-3 whitespace-nowrap">{format(new Date(l.created_at), 'dd/MM/yyyy HH:mm')}</td>
                          <td className="py-1.5 pr-3">
                            <div className="font-medium">{l.recipient_name}</div>
                            {l.recipient_email && <div className="text-[10px] text-muted-foreground">{l.recipient_email}</div>}
                          </td>
                          <td className="py-1.5 pr-3 text-muted-foreground truncate max-w-[200px]">{l.note || '—'}</td>
                          <td className="py-1.5 pr-3 whitespace-nowrap">{l.uses} / {l.max_uses}</td>
                          <td className="py-1.5 pr-3 whitespace-nowrap">{format(new Date(l.expires_at), 'dd/MM/yyyy HH:mm')}</td>
                          <td className="py-1.5 pr-3">{l.pin_hash ? 'Yes' : 'No'}</td>
                          <td className="py-1.5 pr-3">
                            <Badge variant={st.tone} className="text-[10px]">{st.label}</Badge>
                          </td>
                          <td className="py-1.5 text-right">
                            {st.label === 'Active' ? (
                              <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void revokeShopLink(l.id)}>
                                Withdraw
                              </Button>
                            ) : <span className="text-muted-foreground">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <p className="text-[11px] text-muted-foreground">
          IPs are SHA-256 hashed before storage. No personally-identifiable network data is retained.
          Public surfaces audited: <code>/report</code>, <code>/journey</code>, <code>/phase</code>,
          <code> /p</code>, <code>/book</code>, <code>/snap</code>, <code>/aligner-confirm</code>, <code>/v</code>,
          <code> /shop-link</code>.
        </p>

      </main>
    </div>
  );
}
