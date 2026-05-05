/**
 * PatientAppointmentsTab — patient-scoped appointments list with inline create.
 * Extracted from PatientDetail.tsx as part of the god-file split.
 */
import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const STATUS_COLORS: Record<string, string> = {
  scheduled: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  confirmed: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  checked_in: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  in_progress: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
  completed: 'bg-primary/10 text-primary',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  no_show: 'bg-muted text-muted-foreground',
};

const TYPES = ['consultation', 'procedure', 'followup', 'emergency', 'checkup'];

interface Props {
  patientId: string;
  userId: string;
  profiles: Record<string, string>;
  navigate: (path: string) => void;
}

export default function PatientAppointmentsTab({ patientId, userId, profiles }: Props) {
  const [appts, setAppts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewAppt, setShowNewAppt] = useState(false);
  const [doctors, setDoctors] = useState<{ user_id: string; display_name: string }[]>([]);
  const [newApptDate, setNewApptDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [newApptTime, setNewApptTime] = useState('09:00');
  const [newApptDuration, setNewApptDuration] = useState('30');
  const [newApptType, setNewApptType] = useState('consultation');
  const [newApptDoctor, setNewApptDoctor] = useState('');
  const [newApptRoom, setNewApptRoom] = useState('');
  const [savingAppt, setSavingAppt] = useState(false);

  const loadAppts = () => {
    supabase.from('appointments').select('*')
      .eq('patient_id', patientId)
      .eq('is_deleted', false)
      .order('appointment_date', { ascending: false })
      .order('start_time', { ascending: false })
      .then(({ data }) => { setAppts(data || []); setLoading(false); });
  };

  useEffect(() => {
    loadAppts();
    Promise.all([
      supabase.from('user_roles').select('user_id').in('role', ['doctor', 'admin']),
      supabase.from('profiles_public').select('user_id, display_name'),
    ]).then(([rolesRes, profsRes]) => {
      const pMap: Record<string, string> = {};
      profsRes.data?.forEach(p => { pMap[p.user_id] = p.display_name || 'Unknown'; });
      const docIds = [...new Set((rolesRes.data || []).map(r => r.user_id))];
      setDoctors(docIds.map(uid => ({ user_id: uid, display_name: pMap[uid] || 'Unknown' })));
    });

    const channel = supabase
      .channel(`patient-appts-${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `patient_id=eq.${patientId}` }, () => loadAppts())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  const createAppointment = async () => {
    if (!newApptDoctor) { toast.error('Select a doctor'); return; }
    setSavingAppt(true);
    const providerName = doctors.find(d => d.user_id === newApptDoctor)?.display_name || null;
    const { error } = await supabase.from('appointments').insert({
      patient_id: patientId,
      provider_id: newApptDoctor,
      provider_name: providerName,
      appointment_date: newApptDate,
      start_time: newApptTime,
      duration_minutes: parseInt(newApptDuration),
      type: newApptType,
      room: newApptRoom || null,
      created_by: userId,
    });
    if (error) toast.error('Failed to create');
    else {
      toast.success('Appointment created');
      setShowNewAppt(false);
      loadAppts();
    }
    setSavingAppt(false);
  };

  const updateStatus = async (apptId: string, status: string) => {
    const { error } = await supabase.from('appointments').update({ status }).eq('id', apptId);
    if (error) toast.error('Failed to update');
    else toast.success(`Marked as ${status.replace('_', ' ')}`);
  };

  if (loading) return <div className="text-sm text-muted-foreground animate-pulse py-8 text-center">Loading appointments...</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Patient Appointments</h2>
        <Button size="sm" onClick={() => setShowNewAppt(!showNewAppt)} className="gap-1">
          <Plus className="w-3 h-3" /> New Appointment
        </Button>
      </div>

      {showNewAppt && (
        <Card className="border-primary/20 bg-primary/5 p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Date</Label>
              <Input type="date" className="h-8 text-xs" value={newApptDate} onChange={e => setNewApptDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Time</Label>
              <Input type="time" className="h-8 text-xs" value={newApptTime} onChange={e => setNewApptTime(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Duration</Label>
              <Select value={newApptDuration} onValueChange={setNewApptDuration}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="15">15 min</SelectItem>
                  <SelectItem value="30">30 min</SelectItem>
                  <SelectItem value="45">45 min</SelectItem>
                  <SelectItem value="60">60 min</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Type</Label>
              <Select value={newApptType} onValueChange={setNewApptType}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Doctor</Label>
              <Select value={newApptDoctor} onValueChange={setNewApptDoctor}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select doctor" /></SelectTrigger>
                <SelectContent>
                  {doctors.map(d => <SelectItem key={d.user_id} value={d.user_id}>{d.display_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Room</Label>
              <Input className="h-8 text-xs" placeholder="e.g. Room 1" value={newApptRoom} onChange={e => setNewApptRoom(e.target.value)} />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <Button size="sm" variant="ghost" onClick={() => setShowNewAppt(false)}>Cancel</Button>
            <Button size="sm" onClick={createAppointment} disabled={savingAppt}>{savingAppt ? 'Creating...' : 'Create'}</Button>
          </div>
        </Card>
      )}

      {appts.length === 0 && !showNewAppt ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No appointments for this patient.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {appts.map(appt => (
            <Card key={appt.id}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="text-center min-w-[70px]">
                    <p className="text-xs font-medium">{format(new Date(appt.appointment_date), 'dd/MM/yyyy')}</p>
                    <p className="text-sm font-mono font-bold">{appt.start_time?.slice(0, 5)}</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium capitalize">{appt.type}</p>
                    <p className="text-xs text-muted-foreground">
                      Dr. {profiles[appt.provider_id] || appt.provider_name || 'Unknown'}
                      {appt.room ? ` • Room ${appt.room}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={`text-[10px] ${STATUS_COLORS[appt.status] || 'bg-muted'}`}>{appt.status.replace('_', ' ')}</Badge>
                  {appt.status === 'checked_in' && (
                    <Button size="sm" variant="outline" className="text-xs" onClick={() => updateStatus(appt.id, 'in_progress')}>Start</Button>
                  )}
                  {appt.status === 'in_progress' && (
                    <Button size="sm" variant="outline" className="text-xs" onClick={() => updateStatus(appt.id, 'completed')}>Complete</Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
