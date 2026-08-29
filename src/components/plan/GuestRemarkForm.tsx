/**
 * GuestRemarkForm — lets someone holding a share link add a remark without an
 * account. Text only. Identity is not verified; a short notice tells the guest
 * their details are shared with the people who manage this plan.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { submitGuestRemark } from '@/lib/guest-remark.functions';

export interface GuestRemarkConfig {
  token: string;
  type: 'report' | 'phase';
  pin?: string | null;
  planId?: string | null;
  enabled: boolean;
  /** null = unlimited */
  remaining: number | null;
}

interface Props {
  config: GuestRemarkConfig;
  onPosted?: () => void;
}

export default function GuestRemarkForm({ config, onPosted }: Props) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [text, setText] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const remaining = config.remaining;
  if (!config.enabled || remaining === 0) {
    return (
      <p className="rounded-md border border-border/50 bg-muted/20 p-3 text-xs text-muted-foreground">
        Remarks are closed for this link.
      </p>
    );
  }

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res: any = await submitGuestRemark({
        data: {
          token: config.token,
          type: config.type,
          plan_id: config.planId ?? null,
          pin: config.pin ?? null,
          name,
          phone: phone || null,
          email: email || null,
          remark_text: text,
          consent,
        },
      });
      if (!res?.ok) { toast.error(res?.error || 'Could not send your remark.'); return; }
      toast.success('Remark sent');
      setText(''); setConsent(false); setDone(true);
      onPosted?.();
    } catch (e: any) {
      toast.error(e?.message || 'Could not send your remark.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-md border border-border/50 bg-muted/20 p-3 text-xs text-muted-foreground">
        Thank you — your remark has been sent.
        <Button variant="link" size="sm" className="h-6 px-1 text-xs" onClick={() => setDone(false)}>
          Add another
        </Button>
      </div>
    );
  }

  const canSend = name.trim().length >= 2 && text.trim().length >= 2 && consent && !busy;

  return (
    <div className="space-y-2 rounded-md border border-border/50 p-3 print:hidden">
      <p className="text-xs font-medium">Add a remark</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name*" className="h-8 text-xs" />
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="h-8 text-xs" inputMode="tel" />
        <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="h-8 text-xs" inputMode="email" />
      </div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Write your remark…"
        rows={3}
        className="text-xs"
        maxLength={4000}
      />
      <label className="flex items-start gap-2 text-[11px] leading-snug text-muted-foreground">
        <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
        <span>The details you enter here are shared with the people managing this plan. If you would rather not share them, please do not continue.</span>
      </label>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-muted-foreground">
          {remaining === null ? 'Text only' : `Text only · ${remaining} remark${remaining === 1 ? '' : 's'} left on this link`}
        </span>
        <Button size="sm" className="h-7 gap-1 text-xs" disabled={!canSend} onClick={submit}>
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />} Send
        </Button>
      </div>
    </div>
  );
}
