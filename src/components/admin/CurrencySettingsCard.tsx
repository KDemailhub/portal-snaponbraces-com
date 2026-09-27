/**
 * CurrencySettingsCard — admin control for billing currencies.
 *
 *  - Workspace default billing currency (used when an organisation has none).
 *  - Each organisation's own billing currency.
 *  - Default exchange rates (1 USD = N local), refreshable from the live
 *    market feed. These are only the fallback proposal; every invoice freezes
 *    the rate it was saved with, so changing them never alters past records.
 */
import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { toast } from 'sonner';
import { Coins, RefreshCw, Save } from 'lucide-react';
import { CURRENCY_LIST, getCurrencySettings, invalidateCurrencySettings, round6 } from '@/lib/money';
import { getLiveFxRates } from '@/lib/fx-rates.functions';
import { logAction } from '@/lib/audit';
import { useAuth } from '@/hooks/useAuth';

type Org = { id: string; name: string; default_currency: string | null };
const OPTIONS = CURRENCY_LIST.map(c => ({ value: c.code, label: `${c.code} — ${c.name}`, keywords: c.name }));

export default function CurrencySettingsCard() {
  const { user } = useAuth();
  const fetchLive = useServerFn(getLiveFxRates);
  const [defaultCurrency, setDefaultCurrency] = useState('USD');
  const [rates, setRates] = useState<Record<string, string>>({});
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      invalidateCurrencySettings();
      const s = await getCurrencySettings();
      setDefaultCurrency(s.default_currency || 'USD');
      setUpdatedAt(s.default_fx_updated_at ?? null);
      setRates(Object.fromEntries(CURRENCY_LIST.filter(c => c.code !== 'USD').map(c => [c.code, String(s.default_fx[c.code] ?? '')])));
      const { data } = await supabase.from('organisations').select('id, name, default_currency').is('archived_at', null).order('name').limit(500);
      setOrgs((data as Org[]) || []);
    })();
  }, []);

  const pullLive = async () => {
    setBusy(true);
    try {
      const live = await fetchLive();
      if (!live) { toast.error('Live rates are unavailable right now — keep the current ones or type them in.'); return; }
      setRates(r => {
        const next = { ...r };
        for (const c of CURRENCY_LIST) if (c.code !== 'USD' && live.rates[c.code]) next[c.code] = String(round6(live.rates[c.code]));
        return next;
      });
      setUpdatedAt(live.fetched_at);
      toast.success(`Fetched rates for ${live.rate_date}. Press Save to keep them.`);
    } finally { setBusy(false); }
  };

  const save = async () => {
    const fx: Record<string, number> = { USD: 1 };
    for (const [k, v] of Object.entries(rates)) {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) { toast.error(`Rate for ${k} must be a positive number`); return; }
      fx[k] = round6(n);
    }
    setBusy(true);
    try {
      const { data: row } = await supabase.from('app_settings').select('value').eq('key', 'global').maybeSingle();
      const value = { ...((row?.value as Record<string, unknown>) || {}), base_currency: 'USD', default_currency: defaultCurrency, default_fx: fx, default_fx_updated_at: updatedAt || new Date().toISOString() };
      const { error } = await supabase.from('app_settings').upsert({ key: 'global', value: value as any, updated_by: user?.id ?? null, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) { toast.error(error.message); return; }
      invalidateCurrencySettings();
      await logAction({ action: 'Currency settings updated', target_type: 'settings', target_id: 'global', target_name: 'Currency', user_id: user?.id || '', user_name: user?.email || '', details: `Default ${defaultCurrency}; rates ${Object.entries(fx).map(([k, v]) => `${k}=${v}`).join(', ')}` });
      toast.success('Currency settings saved');
    } finally { setBusy(false); }
  };

  const setOrgCurrency = async (org: Org, cur: string) => {
    const value = cur === '__none' ? null : cur;
    const { error } = await supabase.from('organisations').update({ default_currency: value } as any).eq('id', org.id);
    if (error) { toast.error(error.message); return; }
    setOrgs(list => list.map(o => o.id === org.id ? { ...o, default_currency: value } : o));
    await logAction({ action: 'Organisation currency set', target_type: 'organisation', target_id: org.id, target_name: org.name, user_id: user?.id || '', user_name: user?.email || '', new_value: value || 'workspace default', details: `Billing currency set to ${value || 'workspace default'}` });
    toast.success(`${org.name} now bills in ${value || 'the workspace default'}`);
  };

  return (
    <Card id="currency" className="scroll-mt-20">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><Coins className="h-4 w-4" /> Currency &amp; exchange rates</CardTitle>
        <p className="text-xs text-muted-foreground">
          Reports roll up in US dollars. New invoices and estimates start in the organisation's currency and propose today's live market rate (or the default below if the live feed is down). The rate is frozen on each record when saved — changing these never alters past invoices.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="max-w-xs space-y-1">
          <Label className="text-xs">Workspace default billing currency</Label>
          <SearchableSelect value={defaultCurrency} onValueChange={setDefaultCurrency} options={OPTIONS} searchPlaceholder="Search currencies…" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Label className="text-xs">Default rates (1 USD = ?)</Label>
            <span className="text-[11px] text-muted-foreground">{updatedAt ? `Last refreshed ${new Date(updatedAt).toLocaleString('en-GB')}` : 'Never refreshed from live source'}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {CURRENCY_LIST.filter(c => c.code !== 'USD').map(c => (
              <div key={c.code} className="space-y-0.5">
                <Label className="text-[11px] text-muted-foreground">{c.code}</Label>
                <Input type="number" step="0.0001" min="0" value={rates[c.code] ?? ''} onChange={e => setRates(r => ({ ...r, [c.code]: e.target.value }))} className="h-8 text-sm" />
              </div>
            ))}
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button size="sm" variant="outline" onClick={pullLive} disabled={busy} className="gap-1"><RefreshCw className="h-3.5 w-3.5" /> Fetch today's live rates</Button>
            <Button size="sm" onClick={save} disabled={busy} className="gap-1"><Save className="h-3.5 w-3.5" /> Save</Button>
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs">Organisation billing currency</Label>
          {orgs.length === 0 && <p className="text-xs text-muted-foreground">No organisations yet.</p>}
          <div className="divide-y rounded-md border">
            {orgs.map(o => (
              <div key={o.id} className="flex items-center justify-between gap-2 p-2">
                <span className="text-sm truncate">{o.name}</span>
                <div className="w-56 shrink-0">
                  <SearchableSelect
                    value={o.default_currency || '__none'}
                    onValueChange={(v) => void setOrgCurrency(o, v)}
                    options={[{ value: '__none', label: 'Workspace default' }, ...OPTIONS]}
                    searchPlaceholder="Search currencies…"
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
