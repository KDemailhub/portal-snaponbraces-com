/**
 * OrgProfileCard — admin editor for the `org_profile` app_settings singleton.
 *
 * These defaults flow into:
 *  - EstimateBuilder (seller/merchant block + terms & conditions)
 *  - Consent placeholder resolution (see src/lib/consent-placeholders.ts)
 *  - Any future invoice/estimate print surface that reads app_settings.org_profile
 */
import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Building2, Loader2, Pencil, Save, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface OrgProfile {
  brand_name: string;
  email: string;
  phone: string;
  address: string;
  gst_number: string;
  bank_details: string;
  terms_conditions: string;
  website: string;
}

const EMPTY: OrgProfile = {
  brand_name: '', email: '', phone: '', address: '',
  gst_number: '', bank_details: '', terms_conditions: '', website: '',
};

export default function OrgProfileCard() {
  const [profile, setProfile] = useState<OrgProfile>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  /**
   * A saved profile reads back as a record, not a form. Leaving the inputs open
   * after a save makes it look as though nothing was stored, so a profile that
   * exists opens read-only with an Edit button, and editing is a deliberate step.
   */
  const [editing, setEditing] = useState(false);
  const [snapshot, setSnapshot] = useState<OrgProfile>(EMPTY);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'org_profile')
        .maybeSingle();
      const v = (data?.value as Partial<OrgProfile> | null) ?? {};
      const next = { ...EMPTY, ...v };
      setProfile(next);
      setSnapshot(next);
      // Nothing published yet → open straight into the form; there is nothing to read.
      setEditing(Object.values(next).every(x => !String(x ?? '').trim()));
      setLoading(false);
    })();
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const { error } = await supabase
        .from('app_settings')
        .upsert({ key: 'org_profile', value: profile as any }, { onConflict: 'key' });
      if (error) throw error;
      setSnapshot(profile);
      setEditing(false);
      toast.success('Org profile saved');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const set = <K extends keyof OrgProfile>(k: K, v: OrgProfile[K]) =>
    setProfile(p => ({ ...p, [k]: v }));

  const Row = ({ label, value }: { label: string; value: string }) => (
    <div className="space-y-0.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-sm whitespace-pre-wrap">
        {value?.trim() ? value : <span className="text-muted-foreground">—</span>}
      </div>
    </div>
  );

  return (
    <Card id="org-profile" className="scroll-mt-20">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Building2 className="w-4 h-4" /> Org Profile
          </CardTitle>
          {!loading && !editing && (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setEditing(true)}>
              <Pencil className="w-3.5 h-3.5" /> Edit
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Seller / company defaults used on estimates, invoices and consent forms.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
          </div>
        ) : !editing ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Row({ label: "Brand / Company name", value: profile.brand_name })}
            {Row({ label: "Website", value: profile.website })}
            {Row({ label: "Email", value: profile.email })}
            {Row({ label: "Phone", value: profile.phone })}
            {Row({ label: "GST / Tax ID", value: profile.gst_number })}
            <div className="md:col-span-2">{Row({ label: "Address", value: profile.address })}</div>
            <div className="md:col-span-2">{Row({ label: "Bank / UPI details", value: profile.bank_details })}</div>
            <div className="md:col-span-2">{Row({ label: "Terms & conditions", value: profile.terms_conditions })}</div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <div><Label className="text-xs">Brand / Company name</Label>
                <Input value={profile.brand_name} onChange={e => set('brand_name', e.target.value)} /></div>
              <div><Label className="text-xs">Website</Label>
                <Input value={profile.website} onChange={e => set('website', e.target.value)} /></div>
              <div><Label className="text-xs">Email</Label>
                <Input value={profile.email} onChange={e => set('email', e.target.value)} /></div>
              <div><Label className="text-xs">Phone</Label>
                <Input value={profile.phone} onChange={e => set('phone', e.target.value)} /></div>
              <div className="md:col-span-2"><Label className="text-xs">GST / Tax ID</Label>
                <Input value={profile.gst_number} onChange={e => set('gst_number', e.target.value)} /></div>
            </div>
            <div><Label className="text-xs">Address</Label>
              <Textarea rows={2} value={profile.address} onChange={e => set('address', e.target.value)} /></div>
            <div><Label className="text-xs">Bank / UPI details</Label>
              <Textarea rows={2} value={profile.bank_details} onChange={e => set('bank_details', e.target.value)} /></div>
            <div><Label className="text-xs">Terms &amp; conditions</Label>
              <Textarea rows={4} value={profile.terms_conditions} onChange={e => set('terms_conditions', e.target.value)}
                placeholder="Payment terms, warranty, cancellation policy — carried to estimates and final invoices." /></div>
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                className="gap-1.5"
                disabled={saving}
                onClick={() => { setProfile(snapshot); setEditing(false); }}
              >
                <X className="w-3.5 h-3.5" /> Cancel
              </Button>
              <Button size="sm" onClick={save} disabled={saving} className="gap-1.5">
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {saving ? 'Saving…' : 'Save org profile'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}