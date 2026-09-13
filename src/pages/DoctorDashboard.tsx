import { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useNavigate } from '@/lib/router-compat';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { formatDateTime } from '@/lib/utils';
import { sendNotification } from '@/lib/notifications';
import { Clock, UserCheck, PlayCircle, Calendar, Syringe, ClipboardList, AlertCircle, Search } from 'lucide-react';
import RoleDashboardOverview from '@/components/dashboard/RoleDashboardOverview';
import { ReadFailure } from '@/components/ui/read-failure';
import { firstReadError } from '@/lib/read-error';

interface Appointment {
  id: string;
  patient_id: string;
  provider_id: string;
  provider_name: string | null;
  appointment_date: string;
  start_time: string;
  end_time: string | null;
  duration_minutes: number | null;
  type: string | null;
  status: string | null;
  room: string | null;
  notes: string | null;
  checked_in_at: string | null;
}

const STATUS_COLORS: Record<string, string> = {
  scheduled: 'bg-info/10 text-info',
  confirmed: 'bg-success/10 text-success',
  checked_in: 'bg-success/10 text-success',
  in_progress: 'bg-warning/10 text-warning',
  completed: 'bg-primary/10 text-primary',
  cancelled: 'bg-destructive/10 text-destructive',
  no_show: 'bg-muted text-muted-foreground',
};

export default function DoctorDashboard() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const navigate = useNavigate();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<Record<string, string>>({});
  const [recentProcedures, setRecentProcedures] = useState<any[]>([]);
  const [pendingConsents, setPendingConsents] = useState(0);
  const [pendingTasks, setPendingTasks] = useState(0);

  // Patient search
  const [patientSearch, setPatientSearch] = useState('');
  const [searchResults, setSearchResults] = useState<{ id: string; patient_name: string }[]>([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const today = format(new Date(), 'yyyy-MM-dd');

  useEffect(() => {
    if (effectiveUserId) {
      loadData();
      const channel = supabase
        .channel('doctor-appointments-rt')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => loadData())
        .subscribe();
      return () => { supabase.removeChannel(channel); };
    }
  }, [effectiveUserId]);

  // Patient search with debounce
  useEffect(() => {
    if (patientSearch.length < 2) { setSearchResults([]); setShowSearchResults(false); return; }
    const timer = setTimeout(async () => {
      const { data } = await supabase.from('patients').select('id, patient_name')
        .ilike('patient_name', `%${patientSearch}%`)
        .limit(10);
      setSearchResults(data || []);
      setShowSearchResults(true);
    }, 300);
    return () => clearTimeout(timer);
  }, [patientSearch]);

  const loadData = async () => {
    if (!effectiveUserId) return;
    const [apptRes, ptsRes, procRes, consentsRes, tasksRes] = await Promise.all([
      supabase.from('appointments').select('*')
        .eq('appointment_date', today)
        .eq('provider_id', effectiveUserId)
        .eq('is_deleted', false)
        .order('start_time'),
      supabase.from('patients').select('id, patient_name'),
      supabase.from('procedure_records').select('id, patient_id, procedure_name, status, completed_at')
        .eq('provider_id', effectiveUserId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(5),
      supabase.from('patient_consents').select('id', { count: 'exact' })
        .eq('status', 'draft')
        .eq('is_deleted', false),
      supabase.from('tasks').select('id', { count: 'exact' })
        .eq('assigned_to', effectiveUserId)
        .eq('status', 'pending'),
    ]);

    // An empty chair list and a failed read look identical to a doctor mid-clinic.
    const failure = firstReadError(apptRes, ptsRes, procRes, consentsRes, tasksRes);
    setReadError(failure);
    if (failure) return;
    setAppointments(apptRes.data || []);
    const pMap: Record<string, string> = {};
    ptsRes.data?.forEach(p => { pMap[p.id] = p.patient_name; });
    setPatients(pMap);
    setRecentProcedures(procRes.data || []);
    setPendingConsents(consentsRes.count || 0);
    setPendingTasks(tasksRes.count || 0);
  };

  const waitingRoom = appointments.filter(a => a.status === 'checked_in');
  const todaySchedule = appointments.filter(a => a.status !== 'cancelled');

  const startConsultation = async (appt: Appointment) => {
    const { error } = await supabase.from('appointments').update({ status: 'in_progress' }).eq('id', appt.id);
    if (error) { toast.error('Failed to start consultation'); return; }
    toast.success('Consultation started');
    navigate(`/patient/${appt.patient_id}`);
  };

  return (
    <div className="space-y-6">
      <RoleDashboardOverview />
      {readError && (
        <ReadFailure what="today's schedule" detail={readError} onRetry={() => loadData()} />
      )}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-2xl font-bold">Doctor Dashboard</h1>
        <div className="flex items-center gap-2">
          <div className="relative" ref={searchRef}>
            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8 h-8 w-52 text-xs" placeholder="Search patients..." value={patientSearch}
              onChange={e => setPatientSearch(e.target.value)} onFocus={() => searchResults.length > 0 && setShowSearchResults(true)} onBlur={() => setTimeout(() => setShowSearchResults(false), 200)} />
            {showSearchResults && searchResults.length > 0 && (
              <div className="absolute z-50 w-full mt-1 max-h-48 overflow-y-auto border rounded bg-popover shadow-md">
                {searchResults.map(p => (
                  <button key={p.id} className="w-full text-left text-xs p-2 hover:bg-muted" onClick={() => { navigate(`/patient/${p.id}`); setPatientSearch(''); setShowSearchResults(false); }}>
                    {p.patient_name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Badge variant="outline" className="gap-1">
            <Calendar className="w-3 h-3" /> {format(new Date(), 'dd/MM/yyyy')}
          </Badge>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-4 text-center">
            <UserCheck className="w-6 h-6 mx-auto text-success mb-1" />
            <p className="text-2xl font-bold">{waitingRoom.length}</p>
            <p className="text-xs text-muted-foreground">Waiting</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 text-center">
            <Calendar className="w-6 h-6 mx-auto text-info mb-1" />
            <p className="text-2xl font-bold">{todaySchedule.length}</p>
            <p className="text-xs text-muted-foreground">Today's Appointments</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 text-center">
            <ClipboardList className="w-6 h-6 mx-auto text-warning mb-1" />
            <p className="text-2xl font-bold">{pendingConsents}</p>
            <p className="text-xs text-muted-foreground">Pending Consents</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 text-center">
            <AlertCircle className="w-6 h-6 mx-auto text-primary mb-1" />
            <p className="text-2xl font-bold">{pendingTasks}</p>
            <p className="text-xs text-muted-foreground">Open Tasks</p>
          </CardContent>
        </Card>
      </div>

      {/* Waiting Room */}
      <Card className={waitingRoom.length > 0 ? 'border-success/30 shadow-emerald-500/10 shadow-lg' : ''}>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-success" />
            Waiting Room
            {waitingRoom.length > 0 && <Badge className="bg-success text-white">{waitingRoom.length}</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {waitingRoom.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No patients currently waiting</p>
          ) : (
            <div className="space-y-2">
              {waitingRoom.map(appt => (
                <div key={appt.id} className="flex items-center justify-between p-3 rounded-lg bg-success/10 border border-success/30">
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-success animate-pulse" />
                    <div>
                      <p className="font-medium text-sm cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${appt.patient_id}`)}>{patients[appt.patient_id] || 'Unknown'}</p>
                      <p className="text-xs text-muted-foreground">
                        Checked in {appt.checked_in_at ? formatDateTime(appt.checked_in_at) : ''} • {appt.type} • {appt.room ? `Room ${appt.room}` : 'No room'}
                      </p>
                    </div>
                  </div>
                  <Button size="sm" onClick={() => startConsultation(appt)} className="gap-1">
                    <PlayCircle className="w-3 h-3" /> Start
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Today's Schedule */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Clock className="w-4 h-4" /> Today's Schedule
          </CardTitle>
        </CardHeader>
        <CardContent>
          {todaySchedule.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No appointments today</p>
          ) : (
            <div className="space-y-2">
              {todaySchedule.map(appt => (
                <div key={appt.id} className="flex items-center justify-between p-3 rounded-lg border">
                  <div className="flex items-center gap-3">
                    <div className="text-center min-w-[50px]">
                      <p className="text-sm font-mono font-bold">{appt.start_time?.slice(0, 5)}</p>
                      <p className="text-[10px] text-muted-foreground">{appt.duration_minutes}min</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${appt.patient_id}`)}>{patients[appt.patient_id] || 'Unknown'}</p>
                      <p className="text-xs text-muted-foreground capitalize">{appt.type}{appt.room ? ` • Room ${appt.room}` : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={`text-[10px] ${STATUS_COLORS[appt.status ?? ''] || 'bg-muted'}`}>
                      {(appt.status ?? '').replace('_', ' ')}
                    </Badge>
                    {appt.status === 'checked_in' && (
                      <Button size="sm" variant="outline" onClick={() => startConsultation(appt)} className="gap-1 text-xs">
                        <PlayCircle className="w-3 h-3" /> Start
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Procedures */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Syringe className="w-4 h-4" /> Recent Procedures
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recentProcedures.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No recent procedures</p>
          ) : (
            <div className="space-y-2">
              {recentProcedures.map(proc => (
                <div key={proc.id} className="flex items-center justify-between p-2 rounded border">
                  <div>
                    <p className="text-sm font-medium">{proc.procedure_name}</p>
                    <p className="text-xs text-muted-foreground">{patients[proc.patient_id] || 'Unknown'}</p>
                  </div>
                  <Badge variant="outline" className="text-[10px] capitalize">{proc.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
