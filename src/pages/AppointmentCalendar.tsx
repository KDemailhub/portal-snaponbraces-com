import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Calendar, Clock, Plus, ChevronLeft, ChevronRight, Search, User } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { toast } from 'sonner';
import { format, addDays, startOfWeek, isSameDay, parseISO, startOfMonth, endOfMonth, eachDayOfInterval, addMonths, getDay } from 'date-fns';

interface Appointment {
  id: string;
  patient_id: string;
  provider_id: string;
  appointment_date: string;
  start_time: string;
  end_time: string | null;
  duration_minutes: number;
  type: string;
  status: string;
  room: string | null;
  notes: string | null;
}

const HOURS = Array.from({ length: 12 }, (_, i) => i + 8); // 8 AM to 7 PM
const TYPES = ['consultation', 'procedure', 'followup', 'emergency', 'checkup'];
const STATUSES = ['scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show'];

const STATUS_COLORS: Record<string, string> = {
  scheduled: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  confirmed: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  checked_in: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  in_progress: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
  completed: 'bg-primary/10 text-primary',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  no_show: 'bg-muted text-muted-foreground',
};

export default function AppointmentCalendar() {
  const { user } = useAuth();
  const { isAdmin, isDoctor } = useRole();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<{ id: string; patient_name: string }[]>([]);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('week');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [search, setSearch] = useState('');

  // New appointment form
  const [formPatientId, setFormPatientId] = useState('');
  const [formDate, setFormDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [formStartTime, setFormStartTime] = useState('09:00');
  const [formDuration, setFormDuration] = useState('30');
  const [formType, setFormType] = useState('consultation');
  const [formRoom, setFormRoom] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadData(); }, [currentDate, viewMode]);

  const loadData = async () => {
    const start = viewMode === 'month' ? startOfMonth(currentDate) : viewMode === 'week' ? startOfWeek(currentDate, { weekStartsOn: 1 }) : currentDate;
    const end = viewMode === 'month' ? endOfMonth(currentDate) : viewMode === 'week' ? addDays(start, 6) : currentDate;

    const { data: appts } = await supabase.from('appointments').select('*')
      .gte('appointment_date', format(start, 'yyyy-MM-dd'))
      .lte('appointment_date', format(end, 'yyyy-MM-dd'))
      .order('start_time');
    setAppointments(appts || []);

    const { data: pts } = await supabase.from('patients').select('id, patient_name').order('patient_name');
    setPatients(pts || []);

    const { data: profs } = await supabase.from('profiles').select('user_id, display_name');
    const map: Record<string, string> = {};
    profs?.forEach(p => { map[p.user_id] = p.display_name || 'Unknown'; });
    setProfiles(map);
  };

  const weekDays = useMemo(() => {
    if (viewMode === 'month') return [];
    const start = viewMode === 'week' ? startOfWeek(currentDate, { weekStartsOn: 1 }) : currentDate;
    return Array.from({ length: viewMode === 'week' ? 7 : 1 }, (_, i) => addDays(start, i));
  }, [currentDate, viewMode]);

  const monthDays = useMemo(() => {
    if (viewMode !== 'month') return [];
    const start = startOfMonth(currentDate);
    const end = endOfMonth(currentDate);
    return eachDayOfInterval({ start, end });
  }, [currentDate, viewMode]);

  const createAppointment = async () => {
    if (!user || !formPatientId) return;
    setSaving(true);
    const { error } = await supabase.from('appointments').insert({
      patient_id: formPatientId,
      provider_id: user.id,
      appointment_date: formDate,
      start_time: formStartTime,
      duration_minutes: parseInt(formDuration),
      type: formType,
      room: formRoom || null,
      notes: formNotes || null,
      created_by: user.id,
    });
    if (error) toast.error('Failed to create appointment');
    else { toast.success('Appointment created'); setDialogOpen(false); loadData(); }
    setSaving(false);
  };

  const updateStatus = async (id: string, status: string) => {
    const updates: any = { status, updated_at: new Date().toISOString() };
    if (status === 'checked_in' && user) {
      updates.checked_in_at = new Date().toISOString();
      updates.checked_in_by = user.id;
    }
    await supabase.from('appointments').update(updates).eq('id', id);
    loadData();
  };

  const getPatientName = (id: string) => patients.find(p => p.id === id)?.patient_name || 'Unknown';

  const filteredAppointments = search
    ? appointments.filter(a => getPatientName(a.patient_id).toLowerCase().includes(search.toLowerCase()))
    : appointments;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Appointments</h1>
          <p className="text-sm text-muted-foreground">{format(currentDate, 'MMMM yyyy')}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8 h-8 w-48 text-xs" placeholder="Search patients..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Select value={viewMode} onValueChange={(v: 'day' | 'week' | 'month') => setViewMode(v)}>
            <SelectTrigger className="w-24 h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="day">Day</SelectItem>
              <SelectItem value="week">Week</SelectItem>
              <SelectItem value="month">Month</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => setDialogOpen(true)} className="gap-1">
            <Plus className="w-3 h-3" /> New
          </Button>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <Button variant="outline" size="sm" onClick={() => setCurrentDate(addDays(currentDate, viewMode === 'month' ? -30 : viewMode === 'week' ? -7 : -1))}>
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCurrentDate(new Date())}>Today</Button>
        <Button variant="outline" size="sm" onClick={() => setCurrentDate(addDays(currentDate, viewMode === 'month' ? 30 : viewMode === 'week' ? 7 : 1))}>
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      {/* Month View */}
      {viewMode === 'month' && (
        <div>
          <div className="grid grid-cols-7 gap-1 mb-1">
            {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => (
              <div key={d} className="text-center text-[10px] font-medium text-muted-foreground py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {/* Empty cells for days before month start */}
            {Array.from({ length: (getDay(monthDays[0]) + 6) % 7 }).map((_, i) => <div key={`empty-${i}`} className="h-20" />)}
            {monthDays.map(day => {
              const dayAppts = filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), day));
              return (
                <div key={day.toISOString()} className={`h-20 border rounded p-1 text-xs cursor-pointer hover:bg-muted/50 ${isSameDay(day, new Date()) ? 'border-primary bg-primary/5' : ''}`}
                  onClick={() => { setCurrentDate(day); setViewMode('day'); }}>
                  <span className={`text-[10px] font-medium ${isSameDay(day, new Date()) ? 'text-primary' : ''}`}>{format(day, 'd')}</span>
                  {dayAppts.length > 0 && (
                    <div className="mt-0.5 space-y-0.5">
                      {dayAppts.slice(0, 2).map(a => (
                        <div key={a.id} className="text-[8px] truncate bg-primary/10 rounded px-1">{a.start_time?.substring(0,5)} {getPatientName(a.patient_id).split(' ')[0]}</div>
                      ))}
                      {dayAppts.length > 2 && <div className="text-[8px] text-muted-foreground">+{dayAppts.length - 2} more</div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Day/Week Calendar Grid */}
      {viewMode !== 'month' && (
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${weekDays.length}, 1fr)` }}>
        {weekDays.map(day => (
          <div key={day.toISOString()} className="space-y-1">
            <div className={`text-center p-2 rounded-lg text-xs font-medium ${isSameDay(day, new Date()) ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
              <div>{format(day, 'EEE')}</div>
              <div className="text-lg font-bold">{format(day, 'd')}</div>
            </div>
            <div className="space-y-1 min-h-[200px]">
              {filteredAppointments
                .filter(a => isSameDay(parseISO(a.appointment_date), day))
                .map(appt => (
                  <Card key={appt.id} className="p-2 cursor-pointer hover:shadow-md transition-shadow">
                    <div className="text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px]">{appt.start_time?.substring(0, 5)}</span>
                        <Badge className={`text-[9px] ${STATUS_COLORS[appt.status] || ''}`}>{appt.status}</Badge>
                      </div>
                      <p className="font-medium truncate">{getPatientName(appt.patient_id)}</p>
                      <Badge variant="outline" className="text-[9px]">{appt.type}</Badge>
                      {appt.room && <span className="text-[10px] text-muted-foreground ml-1">Room: {appt.room}</span>}
                      {(appt as any).checked_in_at && <div className="text-[9px] text-emerald-600 font-medium">✓ Checked In {format(new Date((appt as any).checked_in_at), 'HH:mm')}</div>}
                      <div className="flex gap-1 mt-1">
                        {appt.status === 'scheduled' && (
                          <>
                            <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5" onClick={() => updateStatus(appt.id, 'confirmed')}>Confirm</Button>
                            <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" onClick={() => updateStatus(appt.id, 'checked_in')}>Check In</Button>
                          </>
                        )}
                        {appt.status === 'confirmed' && (
                          <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" onClick={() => updateStatus(appt.id, 'checked_in')}>Check In</Button>
                        )}
                        {appt.status === 'checked_in' && (
                          <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5" onClick={() => updateStatus(appt.id, 'in_progress')}>Start</Button>
                        )}
                        {appt.status === 'in_progress' && (
                          <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5" onClick={() => updateStatus(appt.id, 'completed')}>Complete</Button>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Today's List */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Today's Appointments ({filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), new Date())).length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), new Date())).map(a => (
              <div key={a.id} className="flex items-center justify-between p-2 border rounded text-xs">
                <div className="flex items-center gap-3">
                  <span className="font-mono">{a.start_time?.substring(0, 5)}</span>
                  <div>
                    <p className="font-medium">{getPatientName(a.patient_id)}</p>
                    <p className="text-muted-foreground capitalize">{a.type} • {a.duration_minutes}min</p>
                  </div>
                </div>
                <Badge className={STATUS_COLORS[a.status] || ''}>{a.status}</Badge>
              </div>
            ))}
            {filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), new Date())).length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-4">No appointments today</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>New Appointment</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Patient</Label>
              <Select value={formPatientId} onValueChange={setFormPatientId}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select patient" /></SelectTrigger>
                <SelectContent>
                  {patients.map(p => <SelectItem key={p.id} value={p.id}>{p.patient_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Date</Label>
                <Input type="date" className="h-8 text-xs" value={formDate} onChange={e => setFormDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Time</Label>
                <Input type="time" className="h-8 text-xs" value={formStartTime} onChange={e => setFormStartTime(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Duration</Label>
                <Select value={formDuration} onValueChange={setFormDuration}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="15">15 min</SelectItem>
                    <SelectItem value="30">30 min</SelectItem>
                    <SelectItem value="45">45 min</SelectItem>
                    <SelectItem value="60">60 min</SelectItem>
                    <SelectItem value="90">90 min</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Type</Label>
                <Select value={formType} onValueChange={setFormType}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Room</Label>
                <Input className="h-8 text-xs" value={formRoom} onChange={e => setFormRoom(e.target.value)} placeholder="e.g. Room 1" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Notes</Label>
              <Textarea className="text-xs" rows={2} value={formNotes} onChange={e => setFormNotes(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={createAppointment} disabled={saving || !formPatientId}>
              {saving ? 'Creating...' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
