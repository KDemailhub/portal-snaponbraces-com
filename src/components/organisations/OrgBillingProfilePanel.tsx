/**
 * Organisation billing identity — legal name, tax ID, address, bill-number
 * prefix and footer printed on bills this organisation issues. Saved through
 * the update_org_billing_profile RPC, which checks permission and audits.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

type Profile = { legal_name: string; tax_identifier: string; billing_address: string; invoice_prefix: string; invoice_footer: string };
const EMPTY: Profile = { legal_name: '', tax_identifier: '', billing_address: '', invoice_prefix: '', invoice_footer: '' };

export default function OrgBillingProfilePanel({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const [p, setP] = useState<Profile>(EMPTY);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('organisations').select('legal_name, tax_identifier, billing_address, invoice_prefix, invoice_footer').eq('id', orgId).maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setP({
          legal_name: data.legal_name ?? '', tax_identifier: data.tax_identifier ?? '', billing_address: data.billing_address ?? '',
          invoice_prefix: data.invoice_prefix ?? '', invoice_footer: data.invoice_footer ?? '',
        });
      });
  }, [orgId]);

  const prefixOk = p.invoice_prefix === '' || /^[A-Z0-9]{2,8}$/.test(p.invoice_prefix.toUpperCase());

  const save = async () => {
    if (!prefixOk) { toast.error('Prefix must be 2–8 letters or digits'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('update_org_billing_profile', {
      _org: orgId, _legal_name: p.legal_name, _tax_identifier: p.tax_identifier, _billing_address: p.billing_address,
      _invoice_prefix: p.invoice_prefix, _invoice_footer: p.invoice_footer,
    });
    setBusy(false);
    if (error) toast.error(error.code === '23505' ? 'Another organisation already uses this prefix' : error.message);
    else toast.success('Billing details saved');
  };

  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value });
  const year = new Date().getFullYear();

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Billing details</CardTitle></CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label>Legal name</Label><Input value={p.legal_name} onChange={set('legal_name')} disabled={!canEdit} /></div>
        <div className="space-y-1"><Label>Tax ID (GSTIN / VAT)</Label><Input value={p.tax_identifier} onChange={set('tax_identifier')} disabled={!canEdit} /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Billing address</Label><Textarea rows={2} value={p.billing_address} onChange={set('billing_address')} disabled={!canEdit} /></div>
        <div className="space-y-1">
          <Label>Bill number prefix</Label>
          <Input value={p.invoice_prefix} onChange={(e) => setP({ ...p, invoice_prefix: e.target.value.toUpperCase() })} placeholder="INV" maxLength={8} disabled={!canEdit} />
          <p className="text-xs text-muted-foreground">Next bills look like {(p.invoice_prefix || 'INV')}-{year}-0001. Existing bills keep their numbers.</p>
        </div>
        <div className="space-y-1"><Label>Footer note</Label><Input value={p.invoice_footer} onChange={set('invoice_footer')} disabled={!canEdit} /></div>
        {canEdit && <div className="sm:col-span-2"><Button onClick={save} disabled={busy || !prefixOk}>{busy ? 'Saving…' : 'Save billing details'}</Button></div>}
      </CardContent>
    </Card>
  );
}
