/**
 * Admin-only setup helpers on an organisation's Finance tab:
 * copy prices from another organisation, and set up its stockroom from the
 * central lab list. Both skip anything the organisation already has.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useRole } from '@/hooks/useRole';

type Item = { id: string; name: string; category: string | null; unit: string | null };

export default function OrgSetupToolsPanel({ orgId, onChanged }: { orgId: string; onChanged?: () => void }) {
  const { isAdmin } = useRole();
  const [orgs, setOrgs] = useState<Array<{ id: string; name: string }>>([]);
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [have, setHave] = useState<Set<string>>(new Set());
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');

  const load = async () => {
    const [o, m, c] = await Promise.all([
      supabase.from('organisations').select('id, name').is('archived_at', null).neq('id', orgId).order('name').limit(500),
      supabase.from('inventory_items').select('id, name, category, unit').is('org_id', null).eq('is_deleted', false).order('name').limit(1000),
      supabase.from('inventory_items').select('master_item_id').eq('org_id', orgId).eq('is_deleted', false).limit(1000),
    ]);
    setOrgs(o.data ?? []);
    setItems((m.data as Item[]) ?? []);
    setHave(new Set(((c.data ?? []) as Array<{ master_item_id: string | null }>).map((r) => r.master_item_id).filter(Boolean) as string[]));
  };
  useEffect(() => { if (isAdmin) load(); }, [orgId, isAdmin]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter((i) => !s || `${i.name} ${i.category ?? ''}`.toLowerCase().includes(s));
  }, [items, q]);

  if (!isAdmin) return null;

  const copy = async () => {
    if (!from) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('copy_org_prices', { _from: from, _to: orgId });
    setBusy(false);
    if (error) return toast.error(error.message);
    const r = data as { procedures: number; shop: number };
    toast.success(`Copied ${r.procedures} procedure and ${r.shop} Shop prices. Prices already set here were kept.`);
    onChanged?.();
  };

  const seed = async () => {
    if (!pick.size) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('seed_org_stock', { _org: orgId, _master_ids: Array.from(pick) });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(`Added ${data} items to this organisation's stockroom (starting at 0).`);
    setPick(new Set());
    load();
  };

  return (
    <Card className="space-y-5 p-4">
      <div>
        <div className="font-medium">Copy prices from another organisation</div>
        <p className="text-sm text-muted-foreground">Copies its procedure and Shop prices here. Anything already priced here is kept.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Select value={from} onValueChange={setFrom}>
            <SelectTrigger className="w-full sm:w-72"><SelectValue placeholder="Choose organisation" /></SelectTrigger>
            <SelectContent>{orgs.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
          </Select>
          <Button onClick={copy} disabled={!from || busy}>Copy prices</Button>
        </div>
      </div>

      <div>
        <div className="font-medium">Set up stockroom from the central list</div>
        <p className="text-sm text-muted-foreground">Picked items are added to this organisation's own stock at 0, linked to the central item. Already-added items are ticked and greyed.</p>
        <Input className="mt-2" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded border p-2">
          {shown.length === 0 && <div className="text-sm text-muted-foreground">No central items found.</div>}
          {shown.map((i) => {
            const already = have.has(i.id);
            return (
              <label key={i.id} className={`flex items-center gap-2 text-sm ${already ? 'opacity-50' : ''}`}>
                <Checkbox
                  checked={already || pick.has(i.id)}
                  disabled={already}
                  onCheckedChange={(v) => setPick((p) => { const n = new Set(p); v ? n.add(i.id) : n.delete(i.id); return n; })}
                />
                <span className="flex-1">{i.name}</span>
                <span className="text-xs text-muted-foreground">{i.category} · {i.unit}</span>
              </label>
            );
          })}
        </div>
        <Button className="mt-2" onClick={seed} disabled={!pick.size || busy}>Add {pick.size || ''} to stockroom</Button>
      </div>
    </Card>
  );
}
