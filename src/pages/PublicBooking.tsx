/**
 * PublicBooking — unauthenticated /book/:token page.
 * Lets a patient pick a slot and submit name + contact to create a
 * pending_confirmation appointment for the provider's calendar.
 */
import { useEffect, useMemo, useState } from 'react';
import { useParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Loader2, Calendar, KeyRound, CheckCircle2, AlertCircle } from 'lucide-react';
import { format } from 'date-fns';
import { friendlyError } from '@/lib/friendly-error';

interface Slot { start_at: string; duration: number }
interface Loaded {
  provider: { id: string; name: string };
  duration_minutes: number;
  slots: Slot[];
}

export default function PublicBooking() {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState<{ at: string } | null>(null);

  const pinKey = token ? `snapon_book_pin_${token}` : '';
  const cachedPin = () => (pinKey && typeof window !== 'undefined') ? window.sessionStorage.getItem(pinKey) || '' : '';

  useEffect(() => { document.title = 'Book appointment'; }, []);

  const load = async (withPin: string | null) => {
    if (!token) return;
    setLoading(true);
    const { data: res, error: e } = await supabase.rpc('get_public_booking_slots', {
      _token: token!, _pin: withPin ?? undefined,
    });
    setLoading(false);
    const obj = res as any;
    if (e) { setError('Could not load booking link.'); return; }
    if (obj?.error === 'pin_required' || obj?.error === 'bad_pin') {
      setPinRequired(true);
      if (obj.error === 'bad_pin') setPinError('Incorrect PIN.');
      try { window.sessionStorage.removeItem(pinKey); } catch { /* noop */ }
      return;
    }
    if (obj?.error) {
      setError(
        obj.error === 'expired' ? 'This booking link has expired.' :
        obj.error === 'revoked' ? 'This booking link has been deactivated.' :
        'Booking link not found.'
      );
      return;
    }
    setData(obj as Loaded);
    setPinRequired(false);
  };

  useEffect(() => { load(cachedPin() || null); /* eslint-disable-next-line */ }, [token]);

  const submitPin = async () => {
    if (pin.trim().length < 4) return;
    setPinError(null);
    await load(pin.trim());
    if (!error) try { window.sessionStorage.setItem(pinKey, pin.trim()); } catch { /* noop */ }
  };

  const groupedByDay = useMemo(() => {
    const m = new Map<string, Slot[]>();
    (data?.slots || []).forEach(s => {
      const k = format(new Date(s.start_at), 'yyyy-MM-dd');
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(s);
    });
    return Array.from(m.entries());
  }, [data]);

  const submit = async () => {
    if (!picked || !token) return;
    if (!name.trim()) return;
    if (!phone.trim() && !email.trim()) return;
    setBusy(true);
    const { data: res } = await supabase.rpc('create_public_booking', {
      _token: token!,
      _patient_name: name.trim(),
      _contact_phone: phone.trim() || '',
      _contact_email: email.trim() || '',
      _start_at: picked.start_at,
      _notes: notes.trim() || undefined,
      _pin: cachedPin() || undefined,
    });
    setBusy(false);
    const obj = res as any;
    if (obj?.error === 'slot_taken') { await load(cachedPin() || null); setPicked(null); setError('That slot was just taken — please pick another.'); return; }
    if (obj?.error) { setError('Could not book: ' + obj.error); return; }
    if (obj?.ok) setConfirmed({ at: picked.start_at });
  };

  // ── states ────────────────────────────────────────────
  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );

  if (error && !data) return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="max-w-md w-full">
        <CardContent className="py-8 text-center space-y-2">
          <AlertCircle className="w-8 h-8 mx-auto text-destructive" />
          <h1 className="text-lg font-semibold">Unable to open booking</h1>
          <p className="text-sm text-muted-foreground">{friendlyError(error)}</p>
        </CardContent>
      </Card>
    </div>
  );

  if (pinRequired) return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="max-w-sm w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="w-4 h-4" /> Enter PIN
          </CardTitle>
          <CardDescription className="text-xs">Enter the PIN your clinic gave you.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input value={pin} onChange={e => setPin(e.target.value)} maxLength={12}
            className="font-mono text-center text-lg tracking-widest" placeholder="••••" />
          {pinError && <p className="text-xs text-destructive">{pinError}</p>}
          <Button className="w-full" onClick={submitPin} disabled={pin.trim().length < 4}>Continue</Button>
        </CardContent>
      </Card>
    </div>
  );

  if (confirmed) return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="max-w-md w-full">
        <CardContent className="py-10 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 mx-auto text-success" />
          <h1 className="text-lg font-semibold">Booking requested</h1>
          <p className="text-sm text-muted-foreground">
            We've notified <span className="font-medium">{data?.provider.name}</span>.
            You'll receive a confirmation for{' '}
            <span className="font-medium">{format(new Date(confirmed.at), 'EEE d MMM, HH:mm')}</span>.
          </p>
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="min-h-screen bg-muted/30 p-4">
      <div className="max-w-2xl mx-auto space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Calendar className="w-4 h-4" /> Book with {data?.provider.name}
            </CardTitle>
            <CardDescription className="text-xs">
              Pick an available slot. Each appointment is {data?.duration_minutes} minutes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {groupedByDay.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No appointment times are free in the coming days.</p>
            ) : (
              <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1">
                {groupedByDay.map(([day, slots]) => (
                  <div key={day}>
                    <p className="text-xs font-medium text-muted-foreground mb-1">
                      {format(new Date(day), 'EEEE, d MMM')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {slots.map(s => {
                        const isPicked = picked?.start_at === s.start_at;
                        return (
                          <Button key={s.start_at} size="sm"
                            variant={isPicked ? 'default' : 'outline'}
                            className="h-7 text-xs"
                            onClick={() => setPicked(s)}>
                            {format(new Date(s.start_at), 'HH:mm')}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {picked && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your details</CardTitle>
              <CardDescription className="text-xs">
                Confirming <Badge variant="outline">{format(new Date(picked.start_at), 'EEE d MMM, HH:mm')}</Badge>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Full name *</Label>
                <Input value={name} onChange={e => setName(e.target.value)} className="h-9" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Phone</Label>
                  <Input value={phone} onChange={e => setPhone(e.target.value)} className="h-9" inputMode="tel" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Email</Label>
                  <Input value={email} onChange={e => setEmail(e.target.value)} className="h-9" inputMode="email" />
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground">Add your phone number or email so the clinic can confirm.</p>
              <div className="space-y-1">
                <Label className="text-xs">Reason / notes (optional)</Label>
                <Textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} className="text-sm" />
              </div>
              {error && <p className="text-xs text-destructive">{friendlyError(error)}</p>}
              <Button onClick={submit} disabled={busy || !name.trim() || (!phone.trim() && !email.trim())}
                className="w-full">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Request booking'}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
