/**
 * MyBookingPreferences — per-provider working hours / slot defaults.
 * Falls back to global booking_link_settings when no row exists.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';

const DAYS = [
  { v: 1, l: 'Mon' }, { v: 2, l: 'Tue' }, { v: 3, l: 'Wed' },
  { v: 4, l: 'Thu' }, { v: 5, l: 'Fri' }, { v: 6, l: 'Sat' }, { v: 7, l: 'Sun' },
];

const minToTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2,'0')}:${String(m % 60).padStart(2,'0')}`;
const timeToMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
};

export default function MyBookingPreferences() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [slot, setSlot] = useState(30);
  const [dayStart, setDayStart] = useState('09:00');
  const [dayEnd, setDayEnd] = useState('18:00');
  const [lead, setLead] = useState(60);
  const [horizon, setHorizon] = useState(21);
  const [weekdays, setWeekdays] = useState<number[]>([1,2,3,4,5,6]);
  const [defType, setDefType] = useState('consultation');
  const [defDur, setDefDur] = useState(30);

  useEffect(() => {
    if (!user) return;
    (async () => {
      setLoading(true);
      const { data: own } = await supabase.from('provider_booking_settings')
        .select('*').eq('user_id', user.id).maybeSingle();
      const { data: global } = await supabase.from('booking_link_settings').select('*').eq('id', true).maybeSingle();
      const s: any = { ...(global || {}), ...(own || {}) };
      setSlot(s.slot_minutes ?? 30);
      setDayStart(minToTime(s.day_start_minute ?? 540));
      setDayEnd(minToTime(s.day_end_minute ?? 1080));
      setLead(s.lead_time_minutes ?? 60);
      setHorizon(s.horizon_days ?? 21);
      setWeekdays(s.weekdays ?? [1,2,3,4,5,6]);
      setDefType(s.default_appt_type ?? 'consultation');
      setDefDur(s.default_appt_duration ?? 30);
      setLoading(false);
    })();
  }, [user]);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase.from('provider_booking_settings').upsert({
      user_id: user.id,
      slot_minutes: slot,
      day_start_minute: timeToMin(dayStart),
      day_end_minute: timeToMin(dayEnd),
      lead_time_minutes: lead,
      horizon_days: horizon,
      weekdays,
      default_appt_type: defType,
      default_appt_duration: defDur,
      updated_by: user.id,
    } as any);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Booking preferences saved');
  };

  if (loading) {
    return <Card><CardContent className="py-6 flex justify-center"><Loader2 className="w-4 h-4 animate-spin" /></CardContent></Card>;
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">My booking preferences</CardTitle>
        <p className="text-xs text-muted-foreground">Sets when patients can book with you through shared links.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label className="text-xs">Working days</Label>
          <div className="flex flex-wrap gap-1 mt-1">
            {DAYS.map(d => {
              const on = weekdays.includes(d.v);
              return (
                <Button key={d.v} type="button" size="sm"
                  variant={on ? 'default' : 'outline'}
                  onClick={() => setWeekdays(on ? weekdays.filter(x => x !== d.v) : [...weekdays, d.v].sort())}>
                  {d.l}
                </Button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <Label className="text-xs">Day start</Label>
            <Input type="time" value={dayStart} onChange={e => setDayStart(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Day end</Label>
            <Input type="time" value={dayEnd} onChange={e => setDayEnd(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Slot (mins)</Label>
            <Input type="number" min={5} max={240} value={slot} onChange={e => setSlot(Number(e.target.value) || 30)} />
          </div>
          <div>
            <Label className="text-xs">Minimum notice (mins)</Label>
            <Input type="number" min={0} value={lead} onChange={e => setLead(Number(e.target.value) || 0)} />
          </div>
          <div>
            <Label className="text-xs">How far ahead patients can book (days)</Label>
            <Input type="number" min={1} max={120} value={horizon} onChange={e => setHorizon(Number(e.target.value) || 21)} />
          </div>
          <div>
            <Label className="text-xs">Default appointment type</Label>
            <Input value={defType} onChange={e => setDefType(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Default duration (mins)</Label>
            <Input type="number" min={5} max={240} value={defDur} onChange={e => setDefDur(Number(e.target.value) || 30)} />
          </div>
        </div>
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            Save preferences
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
