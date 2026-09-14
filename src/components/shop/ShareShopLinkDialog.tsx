/**
 * ShareShopLinkDialog — mint a browse link for one named recipient.
 *
 * A shop link is a price list, so it is never an open page: a name is required,
 * an expiry is always set, the number of baskets is capped, and a PIN is
 * offered. The link is shown once, because only its hash is stored.
 */
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { generateShopLink } from '@/lib/shop-link.functions';
import { getPublicUrl } from '@/lib/share-utils';

export default function ShareShopLinkDialog({
  open, onOpenChange,
}: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [pin, setPin] = useState('');
  const [days, setDays] = useState('14');
  const [maxUses, setMaxUses] = useState('25');
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  async function mint() {
    setBusy(true);
    try {
      const res: any = await generateShopLink({
        data: {
          recipient_name: name.trim(),
          recipient_email: email.trim() || null,
          note: note.trim() || null,
          pin: pin.trim() || null,
          ttl_minutes: Math.max(1, Number(days) || 14) * 24 * 60,
          max_uses: Math.max(1, Number(maxUses) || 25),
        },
      });
      setUrl(getPublicUrl(`/shop/${res.token}`));
    } catch (e) {
      const msg = String((e as Error)?.message ?? '');
      toast.error(
        msg.includes('recipient_required') ? 'Enter who this link is for.'
          : msg.includes('forbidden') ? 'Your account cannot create shop links. Ask an administrator.'
            : 'Could not create the link. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  function close(v: boolean) {
    if (!v) { setUrl(null); setName(''); setEmail(''); setNote(''); setPin(''); }
    onOpenChange(v);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Share the price list</DialogTitle></DialogHeader>
        {url ? (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Copy this link now — it is shown only once. Send it only to {name}.
            </p>
            <div className="flex gap-2">
              <Input readOnly value={url} className="font-mono text-xs" />
              <Button size="icon" variant="outline" onClick={() => {
                navigator.clipboard.writeText(url).then(() => toast.success('Link copied'));
              }}><Copy className="h-4 w-4" /></Button>
            </div>
            {pin && <p className="text-xs">Tell them the PIN separately: <span className="font-mono">{pin}</span></p>}
            <Button variant="outline" className="w-full" onClick={() => close(false)}>Done</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Who is it for</Label>
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="Clinic or person's name" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Their email (optional)</Label>
              <Input value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Valid for (days)</Label>
                <Input value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Max baskets</Label>
                <Input value={maxUses} onChange={e => setMaxUses(e.target.value.replace(/\D/g, ''))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">PIN (optional)</Label>
                <Input value={pin} onChange={e => setPin(e.target.value)} placeholder="4–12 digits" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Note shown on the page (optional)</Label>
              <Textarea rows={2} value={note} onChange={e => setNote(e.target.value)} />
            </div>
            <Button className="w-full" disabled={busy || name.trim().length < 2} onClick={mint}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Create link'}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
