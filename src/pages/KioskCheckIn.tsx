import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Search, CheckCircle, ArrowLeft, Monitor } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { toast } from 'sonner';
import { format } from 'date-fns';

import { logAction } from '@/lib/audit';

interface TodayAppointment {
  id: string;
  patient_id: string;
  patient_name: string;
  provider_name: string | null;
  start_time: string;
  type: string | null;
  status: string | null;
  checked_in_at: string | null;
  room: string | null;
  duration_minutes: number | null;
  provider_id: string;
}

export default function KioskCheckIn() {
  const { user } = useAuth();
  const { can } = usePermissions();
  const canCheckIn = can('kiosk', 'edit') || can('kiosk', 'create') || can('appointments', 'edit');
  const [search, setSearch] = useState('');
  const [appointments, setAppointments] = useState<TodayAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkedInId, setCheckedInId] = useState<string | null>(null);

  const loadAppointments = useCallback(async () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const { data } = await supabase
      .from('appointments')
      .select('id, patient_id, provider_name, start_time, type, status, checked_in_at, room, duration_minutes, provider_id')
      .eq('appointment_date', today)
      .eq('is_deleted', false)
      .order('start_time');

    if (!data) { setLoading(false); return; }

    // Enrich with patient names
    const patientIds = [...new Set(data.map(a => a.patient_id))];
    const { data: patients } = await supabase
      .from('patients')
      .select('id, patient_name')
      .in('id', patientIds);

    const nameMap: Record<string, string> = {};
    patients?.forEach(p => { nameMap[p.id] = p.patient_name; });

    setAppointments(data.map(a => ({
      ...a,
      patient_name: nameMap[a.patient_id] || 'Unknown',
    })));
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAppointments();
    // Realtime channel below handles updates — no polling needed
  }, [loadAppointments]);

  // Realtime
  useEffect(() => {
    const channel = supabase
      .channel('kiosk-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        loadAppointments();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loadAppointments]);

  const handleCheckIn = async (appt: TodayAppointment) => {
    if (!user) return;
    const { error } = await supabase.from('appointments').update({
      status: 'checked_in',
      checked_in_at: new Date().toISOString(),
      checked_in_by: user.id,
      updated_at: new Date().toISOString(),
    }).eq('id', appt.id);

    if (error) { toast.error('Check-in failed'); return; }

    setCheckedInId(appt.id);

    // Provider notification fans out via the appointment.checked_in domain
    // event reaction — no manual sendNotification call needed here.

    logAction({
      action: 'kiosk_check_in',
      target_type: 'appointment',
      target_id: appt.id,
      target_name: appt.patient_name,
      user_id: user.id,
      user_name: 'Kiosk',
      details: `Patient ${appt.patient_name} checked in via kiosk`,
    });

    // Auto-reset after 5 seconds
    setTimeout(() => {
      setCheckedInId(null);
      setSearch('');
      loadAppointments();
    }, 5000);
  };

  const filtered = search.length >= 2
    ? appointments.filter(a =>
        a.patient_name.toLowerCase().includes(search.toLowerCase()) &&
        ['scheduled', 'confirmed'].includes(a.status ?? '')
      )
    : [];

  const checkedInAppt = appointments.find(a => a.id === checkedInId);

  // Success screen
  if (checkedInId && checkedInAppt) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center space-y-6 animate-in fade-in zoom-in duration-500">
          <div className="mx-auto w-24 h-24 rounded-full bg-success/10 flex items-center justify-center">
            <CheckCircle className="w-14 h-14 text-success" />
          </div>
          <div>
            <h1 className="text-3xl font-bold">Welcome!</h1>
            <p className="text-xl text-muted-foreground mt-2">{checkedInAppt.patient_name}</p>
          </div>
          <div className="text-lg text-muted-foreground">
            <p>You are checked in for your <span className="font-medium capitalize">{String(checkedInAppt.type ?? '').replace(/_/g, ' ')}</span></p>
            <p className="mt-1">at <span className="font-bold">{checkedInAppt.start_time?.substring(0, 5)}</span>
              {checkedInAppt.room && <> in <span className="font-bold">Room {checkedInAppt.room}</span></>}
            </p>
            {checkedInAppt.provider_name && (
              <p className="mt-1">with <span className="font-medium">Dr. {checkedInAppt.provider_name}</span></p>
            )}
          </div>
          <p className="text-sm text-muted-foreground">Please take a seat. We'll call you shortly.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-3">
          <Monitor className="w-6 h-6 text-primary" />
          <div>
            <h1 className="text-lg font-bold">Patient Check-In</h1>
            <p className="text-xs text-muted-foreground">{format(new Date(), 'EEEE, dd MMMM yyyy')}</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" className="text-xs" onClick={() => window.history.back()}>
          <ArrowLeft className="w-3 h-3 mr-1" /> Exit Kiosk
        </Button>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 max-w-2xl mx-auto w-full">
        <div className="w-full space-y-8">
          <div className="text-center">
            <h2 className="text-2xl font-semibold">Welcome</h2>
            <p className="text-muted-foreground mt-1">Search your name to check in for your appointment</p>
          </div>

          {/* Big search */}
          <div className="relative">
            <Search className="absolute left-4 top-4 h-6 w-6 text-muted-foreground" />
            <Input
              className="h-14 pl-12 text-lg rounded-xl border-2 focus-visible:ring-4"
              placeholder="Type your name..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              autoFocus
            />
          </div>

          {/* Results */}
          {search.length >= 2 && (
            <div className="space-y-3">
              {loading ? (
                <p className="text-center text-muted-foreground">Loading...</p>
              ) : filtered.length === 0 ? (
                <Card className="p-8">
                  <p className="text-center text-muted-foreground">No matching appointments found for today</p>
                </Card>
              ) : (
                filtered.map(appt => (
                  <Card key={appt.id} className="overflow-hidden hover:shadow-lg transition-shadow">
                    <CardContent className="p-0">
                      <div className="flex items-center">
                        <div className="flex-1 p-5">
                          <p className="text-lg font-semibold">{appt.patient_name}</p>
                          <div className="flex items-center gap-3 mt-1 text-sm text-muted-foreground">
                            <span className="font-mono font-bold text-foreground">{appt.start_time?.substring(0, 5)}</span>
                            <Badge variant="outline" className="capitalize">{appt.type}</Badge>
                            {appt.room && <span>Room {appt.room}</span>}
                          </div>
                          {appt.provider_name && (
                            <p className="text-sm text-muted-foreground mt-1">Dr. {appt.provider_name}</p>
                          )}
                        </div>
                        <div className="pr-5">
                          <Button
                            size="lg"
                            className="h-14 px-8 text-lg gap-2 rounded-xl"
                            onClick={() => handleCheckIn(appt)}
                            disabled={!canCheckIn}
                          >
                            <CheckCircle className="w-5 h-5" /> Check In
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}

          {/* Today's stats */}
          {search.length < 2 && !loading && (
            <div className="flex justify-center gap-6 text-center text-sm">
              <div>
                <p className="text-2xl font-bold">{appointments.filter(a => a.status === 'scheduled' || a.status === 'confirmed').length}</p>
                <p className="text-muted-foreground">Upcoming</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-success">{appointments.filter(a => a.checked_in_at).length}</p>
                <p className="text-muted-foreground">Checked In</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{appointments.length}</p>
                <p className="text-muted-foreground">Total Today</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
