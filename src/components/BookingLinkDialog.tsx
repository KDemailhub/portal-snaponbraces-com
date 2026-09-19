/**
 * BookingLinkDialog — staff-side: issue / revoke a public /book/:token link
 * for the current provider, with optional PIN, expiry, and slot config.
 */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Loader2, KeyRound, Trash2, Copy, Link as LinkIcon, ShieldCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { getPublicUrl } from '@/lib/share-utils';
import { toast } from 'sonner';
import { formatProjectDate } from '@/lib/format';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  providerId: string;
  providerName?: string;
}

interface Token {
  id: string; token: string; label: string | null;
  duration_minutes: number; slot_start_hour: number; slot_end_hour: number;
  weekdays: number[]; lookahead_days: number;
  expires_at: string | null; revoked_at: string | null; pin_hash: string | null;
  created_at: string;
}

const WD = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

export default function BookingLinkDialog({ open, onOpenChange, providerId, providerName }: Props) {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // form
  const [label, setLabel] = useState('');
  const [duration, setDuration] = useState('30');
  const [startHour, setStartHour] = useState('9');
  const [endHour, setEndHour] = useState('18');
  const [weekdays, setWeekdays] = useState<number[]>([1,2,3,4,5]);
  const [lookahead, setLookahead] = useState('14');
  const [expiresDays, setExpiresDays] = useState('');
  const [pin, setPin] = useState('');

  const refresh = async () => {
    setLoading(true);
    const { data } = await supabase.from('provider_booking_tokens')
      .select('*').eq('provider_id', providerId).order('created_at', { ascending: false }).limit(100);
    setTokens((data as any[]) || []);
    setLoading(false);
  };

  useEffect(() => { if (open) refresh(); /* eslint-disable-next-line */ }, [open, providerId]);

  const create = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('upsert_booking_token', {
        _provider_id: providerId,
        _label: label.trim() || undefined,
        _duration_minutes: parseInt(duration, 10) || 30,
        _slot_start_hour: parseInt(startHour, 10) || 9,
        _slot_end_hour: parseInt(endHour, 10) || 18,
        _weekdays: weekdays,
        _lookahead_days: parseInt(lookahead, 10) || 14,
        _expires_in_days: expiresDays ? parseInt(expiresDays, 10) : undefined,
        _pin: pin.trim() || undefined,
      });
      if (error) throw error;
      toast.success('Booking link created');
      setLabel(''); setPin(''); setExpiresDays('');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const revoke = async (tok: string) => {
    setBusy(true);
    try {
      await supabase.rpc('revoke_booking_token', { _token: tok });
      toast.success('Link revoked');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const copyLink = (tok: string) => {
    const url = getPublicUrl(`/book/${tok}`);
    navigator.clipboard.writeText(url).then(() => toast.success('Link copied'));
  };

  const toggleDay = (d: number) =>
    setWeekdays(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d].sort());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LinkIcon className="w-4 h-4" /> Public booking links
          </DialogTitle>
          <DialogDescription className="text-xs">
            Share these links so patients can self-book with {providerName || 'this provider'}. Bookings arrive as <Badge variant="outline" className="text-[10px]">pending_confirmation</Badge>.
          </DialogDescription>
        </DialogHeader>

        {/* Existing tokens */}
        <div className="space-y-2">
          <p className="text-xs font-medium">Active links</p>
          {loading ? (
            <div className="py-4 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
          ) : tokens.length === 0 ? (
            <p className="text-xs text-muted-foreground">No links yet.</p>
          ) : (
            <div className="space-y-2">
              {tokens.map(t => {
                const expired = t.expires_at && new Date(t.expires_at) < new Date();
                return (
                  <div key={t.id} className="border rounded-md p-2 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium truncate">{t.label || 'Booking link'}</div>
                      <div className="flex gap-1 flex-wrap justify-end">
                        {t.revoked_at ? <Badge variant="destructive">Revoked</Badge> :
                          expired ? <Badge variant="destructive">Expired</Badge> :
                          <Badge>Active</Badge>}
                        {t.pin_hash && <Badge variant="outline" className="gap-1"><KeyRound className="w-3 h-3" /> PIN</Badge>}
                      </div>
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {t.duration_minutes}m slots · {t.slot_start_hour}:00–{t.slot_end_hour}:00 ·
                      {' '}{t.weekdays.map(d => WD[d-1]).join(',')} · {t.lookahead_days}d ahead
                      {t.expires_at && <> · expires {formatProjectDate(t.expires_at)}</>}
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" className="h-6 text-[10px] gap-1"
                        onClick={() => copyLink(t.token)} disabled={!!t.revoked_at || !!expired}>
                        <Copy className="w-3 h-3" /> Copy link
                      </Button>
                      {!t.revoked_at && (
                        <Button size="sm" variant="ghost" className="h-6 text-[10px] gap-1 text-destructive hover:text-destructive"
                          onClick={() => revoke(t.token)} disabled={busy}>
                          <Trash2 className="w-3 h-3" /> Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Create form */}
        <div className="border-t pt-3 space-y-3">
          <p className="text-xs font-medium flex items-center gap-1"><ShieldCheck className="w-3 h-3" /> Create new link</p>
          <div className="space-y-1">
            <Label className="text-xs">Label (optional)</Label>
            <Input value={label} onChange={e => setLabel(e.target.value)} className="h-8 text-xs" placeholder="e.g. Public consults"/>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Duration (min)</Label>
              <Input type="number" min={5} max={240} value={duration} onChange={e => setDuration(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Start hour</Label>
              <Input type="number" min={0} max={23} value={startHour} onChange={e => setStartHour(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">End hour</Label>
              <Input type="number" min={1} max={24} value={endHour} onChange={e => setEndHour(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>
          <div>
            <Label className="text-xs">Weekdays</Label>
            <div className="flex gap-1 mt-1">
              {WD.map((w, i) => (
                <Button key={w} type="button" size="sm"
                  variant={weekdays.includes(i+1) ? 'default' : 'outline'}
                  className="h-7 px-2 text-[10px]"
                  onClick={() => toggleDay(i+1)}>{w}</Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Lookahead (days)</Label>
              <Input type="number" min={1} max={90} value={lookahead} onChange={e => setLookahead(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Expires in (days)</Label>
              <Input type="number" min={1} max={365} value={expiresDays} onChange={e => setExpiresDays(e.target.value)}
                placeholder="never" className="h-8 text-xs" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs flex items-center gap-1"><KeyRound className="w-3 h-3" /> PIN (optional, 4–12 chars)</Label>
            <Input value={pin} onChange={e => setPin(e.target.value)} maxLength={12} className="h-8 text-xs font-mono" />
          </div>
          <Button onClick={create} disabled={busy || weekdays.length === 0} className="w-full">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create booking link'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
