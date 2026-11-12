/**
 * BookingCalendarPanel — reusable slot picker used both by the public
 * /b/:token page and as an in-portal Sheet from the patient companion
 * dashboard. Renders a 14-day grid of available slots and submits a
 * booking_request via the booking-request-submit edge function.
 *
 * Props:
 * - token: booking link token
 * - pin?: PIN if already verified (cached)
 * - prefill?: { name, phone, email } — when shown inside the patient
 *   companion dashboard we already know the patient
 * - onClose?: optional close handler (used by Sheet wrapper)
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Loader2, KeyRound, CheckCircle2, AlertCircle, Calendar as CalIcon, Zap } from 'lucide-react';
import { format, isSameDay, startOfDay } from 'date-fns';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';
import { findNextSlot } from '@/lib/find-next-slot';
import { bookingLinkResolve } from '@/lib/booking-link-resolve.functions';
import { bookingRequestSubmit } from '@/lib/booking-request-submit.functions';
import { friendlyError } from '@/lib/friendly-error';

interface Slot { start: string; end: string }
interface Loaded {
  provider: { id: string; name: string };
  scope: string;
  patient_id: string | null;
  purpose: string | null;
  settings: { slot_minutes: number; day_start: number; day_end: number; weekdays?: number[]; horizon_days?: number };
  timezone?: string;
  slots: Slot[];
}

interface Props {
  token: string;
  pin?: string | null;
  prefill?: { name?: string; phone?: string; email?: string };
  onClose?: () => void;
  hideHeader?: boolean;
}

export default function BookingCalendarPanel({ token, pin, prefill, onClose, hideHeader }: Props) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [pinValue, setPinValue] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [name, setName] = useState(prefill?.name || '');
  const [phone, setPhone] = useState(prefill?.phone || '');
  const [email, setEmail] = useState(prefill?.email || '');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState<{ at: string } | null>(null);

  // Clinic timezone returned by the resolver. All slot labels and date
  // groupings render in this TZ so a patient browsing from a different
  // timezone can't pick a slot that's actually evening at the clinic.
  const clinicTz = data?.timezone || 'Asia/Kolkata';
  const fmtTime = (iso: string) => new Intl.DateTimeFormat(undefined, {
    timeZone: clinicTz, hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso));
  const fmtLongDate = (iso: string) => new Intl.DateTimeFormat(undefined, {
    timeZone: clinicTz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso));
  const tzDayKey = (iso: string) => {
    const f = new Intl.DateTimeFormat('en-CA', {
      timeZone: clinicTz, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(iso));
    const get = (t: string) => f.find(p => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  };

  const pinKey = `snapon_bookv2_pin_${token}`;
  const cachedPin = () =>
    pin || (typeof window !== 'undefined' ? window.sessionStorage.getItem(pinKey) || '' : '');

  const load = async (withPin: string | null) => {
    setLoading(true);
    try {
      const obj: any = await bookingLinkResolve({ data: { token, pin: withPin || undefined } });
      setLoading(false);
      if (obj?.pin_required) { setPinRequired(true); return; }
      setData(obj as Loaded);
      setPinRequired(false);
      setError(null);
    } catch (e: any) {
      setLoading(false);
      const msg = (e?.message || '').toString().toLowerCase();
      if (msg.includes('pin')) { setPinRequired(true); setPinError('Incorrect PIN.'); return; }
      setError(
        msg.includes('expired') ? 'This booking link has expired.' :
        msg.includes('revoked') ? 'This booking link has been deactivated.' :
        msg.includes('exhaust') ? 'This booking link has reached its max uses.' :
        'Booking link not found.'
      );
    }
  };

  useEffect(() => { load(cachedPin() || null); /* eslint-disable-next-line */ }, [token]);

  const submitPin = async () => {
    if (pinValue.trim().length < 4) return;
    setPinError(null);
    await load(pinValue.trim());
    if (!error) try { window.sessionStorage.setItem(pinKey, pinValue.trim()); } catch { /* noop */ }
  };

  const slotsByDay = useMemo(() => {
    const m = new Map<string, Slot[]>();
    (data?.slots || []).forEach(s => {
      const k = tzDayKey(s.start);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(s);
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, clinicTz]);

  const [selectedDay, setSelectedDay] = useState<Date | undefined>(undefined);

  // Auto-pick first day with slots once loaded
  useEffect(() => {
    if (!selectedDay && data) {
      const first = (data.slots || [])[0];
      if (first) {
        // Parse the clinic-local Y-M-D and construct a local Date at that day
        // so the visible calendar matches the clinic's day boundaries.
        const [y, mo, d] = tzDayKey(first.start).split('-').map(Number);
        setSelectedDay(new Date(y, (mo || 1) - 1, d || 1));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, selectedDay]);

  const horizon = data?.settings.horizon_days ?? 21;
  const minDate = startOfDay(new Date());
  const maxDate = new Date(Date.now() + horizon * 86_400_000);

  const isDayDisabled = (d: Date) => {
    if (d < minDate || d > maxDate) return true;
    const k = format(d, 'yyyy-MM-dd');
    return !(slotsByDay.get(k)?.length);
  };

  const daySlots = selectedDay ? (slotsByDay.get(format(selectedDay, 'yyyy-MM-dd')) || []) : [];

  const submit = async () => {
    if (!picked) return;
    if (!name.trim()) return;
    if (!phone.trim() && !email.trim()) return;
    setBusy(true);
    try {
      await bookingRequestSubmit({
        data: {
          token,
          pin: cachedPin() || undefined,
          requester_name: name.trim(),
          requester_phone: phone.trim() || null,
          requester_email: email.trim() || null,
          requested_start: picked.start,
          requested_end: picked.end,
          notes: notes.trim() || null,
        },
      });
      setBusy(false);
      setConfirmed({ at: picked.start });
    } catch (e: any) {
      setBusy(false);
      setError(e?.message || 'Could not submit. Please try again.');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (error && !data) {
    return (
      <div className="py-10 text-center space-y-2">
        <AlertCircle className="w-8 h-8 mx-auto text-destructive" />
        <h2 className="font-semibold">Unable to open booking</h2>
        <p className="text-sm text-muted-foreground">{friendlyError(error)}</p>
        {onClose && <Button variant="outline" size="sm" onClick={onClose}>Close</Button>}
      </div>
    );
  }
  if (pinRequired) {
    return (
      <div className="max-w-sm mx-auto space-y-3 py-6">
        <div className="text-center space-y-1">
          <KeyRound className="w-5 h-5 mx-auto text-muted-foreground" />
          <h2 className="font-semibold text-base">Enter PIN</h2>
          <p className="text-xs text-muted-foreground">Enter the PIN your clinic gave you.</p>
        </div>
        <Input value={pinValue} onChange={e => setPinValue(e.target.value)} maxLength={12}
          className="font-mono text-center text-lg tracking-widest" placeholder="••••" />
        {pinError && <p className="text-xs text-destructive text-center">{pinError}</p>}
        <Button className="w-full" onClick={submitPin} disabled={pinValue.trim().length < 4}>Continue</Button>
      </div>
    );
  }
  if (confirmed) {
    return (
      <div className="py-12 text-center space-y-3">
        <CheckCircle2 className="w-10 h-10 mx-auto text-success" />
        <h2 className="text-lg font-semibold">Booking requested</h2>
        <p className="text-sm text-muted-foreground">
          We've notified <span className="font-medium">{data?.provider.name}</span>.
          You'll receive a confirmation for{' '}
          <span className="font-medium">{fmtLongDate(confirmed.at)}</span>
          <span className="text-[10px] opacity-70"> ({clinicTz})</span>.
        </p>
        {onClose && <Button variant="outline" size="sm" onClick={onClose}>Done</Button>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!hideHeader && (
        <div>
          <h2 className="font-semibold flex items-center gap-2 text-base">
            <CalIcon className="w-4 h-4" /> Book with {data?.provider.name}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Pick an available slot. Each appointment is {data?.settings.slot_minutes} minutes.
            {data?.purpose ? <> · {data.purpose}</> : null}
          </p>
          <p className="text-[10px] text-muted-foreground mt-0.5">
            Times shown in clinic timezone: <span className="font-mono">{clinicTz}</span>
          </p>
        </div>
      )}

      {(data?.slots || []).length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">No appointment times are free in the coming days.</p>
      ) : (
        <>
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" className="h-8 text-xs gap-1"
            onClick={() => {
              const s = findNextSlot(data?.slots || []);
              if (s) {
                setSelectedDay(startOfDay(new Date(s.start)));
                setPicked(s);
              }
            }}>
            <Zap className="h-3 w-3" /> Next available
          </Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4">
          <div className="flex justify-center sm:block">
            <Calendar
              mode="single"
              selected={selectedDay}
              onSelect={(d) => d && setSelectedDay(startOfDay(d))}
              disabled={isDayDisabled}
              fromDate={minDate}
              toDate={maxDate}
              className={cn('p-2 pointer-events-auto rounded-md border')}
            />
          </div>
          <div className="space-y-2 min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              {selectedDay ? format(selectedDay, 'EEEE, d MMM yyyy') : 'Pick a date'}
            </p>
            {selectedDay && daySlots.length === 0 ? (
              <p className="text-xs text-muted-foreground">No slots available this day.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-[40vh] overflow-y-auto pr-1">
                {daySlots.map(s => {
                  const isPicked = picked?.start === s.start;
                  return (
                    <Button key={s.start} size="sm"
                      variant={isPicked ? 'default' : 'outline'}
                      className="h-8 text-xs"
                      onClick={() => setPicked(s)}>
                      {fmtTime(s.start)}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        </>
      )}

      {picked && (
        <div className="space-y-3 border-t pt-4">
          <p className="text-xs">
            Confirming <Badge variant="outline">{fmtLongDate(picked.start)}</Badge>
            <span className="text-[10px] text-muted-foreground ml-1">({clinicTz})</span>
          </p>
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
        </div>
      )}
    </div>
  );
}
