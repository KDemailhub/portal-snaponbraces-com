/**
 * ShareBookingLinkDialog — staff mints a new-system booking link via the
 * booking-link-generate edge function. Returns the raw token exactly once;
 * we surface a copyable URL + QR placeholder.
 *
 * Differs from the legacy BookingLinkDialog (provider_booking_tokens RPC):
 * this writes to public.booking_links (with hashed tokens, scope, audit,
 * lifecycle events) and is approved per the new appointment plan.
 */
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Loader2, Copy, KeyRound, Link as LinkIcon, ShieldCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { bookingLinkGenerate } from '@/lib/booking-link-generate.functions';
import { getPublicUrl } from '@/lib/share-utils';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  providerId: string;
  providerName?: string;
  patientId?: string | null;
  defaultScope?: 'clinic_share' | 'patient_companion' | 'lead_capture';
}

export default function ShareBookingLinkDialog({
  open, onOpenChange, providerId, providerName, patientId, defaultScope = 'clinic_share',
}: Props) {
  const [scope, setScope] = useState(defaultScope);
  const [ttlMinutes, setTtlMinutes] = useState('1440');
  const [maxUses, setMaxUses] = useState('50');
  const [pin, setPin] = useState('');
  const [purpose, setPurpose] = useState('');
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ token: string; expires_at: string; max_uses: number } | null>(null);

  const reset = () => {
    setIssued(null); setPin(''); setPurpose('');
  };

  const generate = async () => {
    setBusy(true);
    try {
      const data = await bookingLinkGenerate({
        data: {
          provider_user_id: providerId,
          scope,
          patient_id: patientId || null,
          purpose: purpose.trim() || null,
          ttl_minutes: parseInt(ttlMinutes, 10) || 1440,
          max_uses: parseInt(maxUses, 10) || 50,
          pin: pin.trim() || null,
        },
      });
      setIssued({
        token: data.token,
        expires_at: data.expires_at,
        max_uses: data.max_uses,
      });
      toast.success('Booking link created');
    } catch (e: any) {
      toast.error(e?.message || 'Could not create the link');
    } finally {
      setBusy(false);
    }
  };

  const url = issued ? getPublicUrl(`/b/${issued.token}`) : '';

  const copy = () => {
    navigator.clipboard.writeText(url).then(() => toast.success('Link copied'));
  };

  const handleClose = (v: boolean) => {
    if (!v) reset();
    onOpenChange(v);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LinkIcon className="w-4 h-4" /> Share booking link
          </DialogTitle>
          <DialogDescription className="text-xs">
            Generate a public link {providerName ? <>for <strong>{providerName}</strong></> : null}. Recipient picks a slot — request lands in your Inbox as <Badge variant="outline" className="text-[10px]">pending</Badge>.
          </DialogDescription>
        </DialogHeader>

        {!issued ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Who is this link for?</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={scope}
                onChange={e => setScope(e.target.value as any)}
              >
                <option value="clinic_share">Anyone (general clinic link)</option>
                <option value="patient_companion">One patient or their carer</option>
                <option value="lead_capture">New patient enquiries</option>
              </select>
              <p className="text-[10px] text-muted-foreground leading-snug">
                {scope === 'clinic_share' && 'Public link for any patient/lead. Requester fills name & phone; lands in your Inbox as pending.'}
                {scope === 'patient_companion' && 'Pre-bound to one patient. Use when emailing/texting the link directly to them.'}
                {scope === 'lead_capture' && 'For marketing & referrals. Tagged so resulting requests route into the CRM Hub lead pipeline.'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Expires in (minutes)</Label>
                <Input type="number" min={15} max={129600} value={ttlMinutes} onChange={e => setTtlMinutes(e.target.value)} className="h-9" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Max uses</Label>
                <Input type="number" min={1} max={500} value={maxUses} onChange={e => setMaxUses(e.target.value)} className="h-9" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Purpose (optional)</Label>
              <Input value={purpose} onChange={e => setPurpose(e.target.value)} className="h-9" placeholder="e.g. Aligner review" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs flex items-center gap-1">
                <KeyRound className="w-3 h-3" /> PIN (optional)
              </Label>
              <Input value={pin} onChange={e => setPin(e.target.value)} maxLength={12} className="h-9 font-mono" placeholder="4–12 chars" />
            </div>
            <p className="text-[10px] text-muted-foreground flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" /> Token is hashed at rest. Raw value is shown only once.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/40 p-3 space-y-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Public URL</p>
              <p className="text-xs font-mono break-all">{url}</p>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Expires {new Date(issued.expires_at).toLocaleString('en-GB')} · {issued.max_uses} uses
            </p>
            <p className="text-[10px] text-warning">
              Save this link now — for security, the raw token cannot be shown again.
            </p>
          </div>
        )}

        <DialogFooter>
          {!issued ? (
            <Button onClick={generate} disabled={busy} className="w-full">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Generate link'}
            </Button>
          ) : (
            <div className="flex gap-2 w-full">
              <Button onClick={copy} variant="outline" className="flex-1 gap-1">
                <Copy className="w-4 h-4" /> Copy
              </Button>
              <Button onClick={reset} variant="ghost">New link</Button>
              <Button onClick={() => handleClose(false)}>Done</Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
