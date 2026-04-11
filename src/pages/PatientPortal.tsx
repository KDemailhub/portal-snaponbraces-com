import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Calendar, FileText, ClipboardList, Stethoscope, FolderOpen } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { format } from 'date-fns';

export default function PatientPortal() {
  const { user } = useAuth();
  const [appointments, setAppointments] = useState<any[]>([]);
  const [treatmentPlans, setTreatmentPlans] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [procedures, setProcedures] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user) loadData();
  }, [user]);

  const loadData = async () => {
    // Get patient IDs linked to this user via user_assignments
    const { data: assignments } = await supabase.from('user_assignments')
      .select('assignment_value').eq('user_id', user!.id).eq('assignment_type', 'patient');
    
    const patientIds = (assignments || []).map(a => a.assignment_value);
    if (patientIds.length === 0) { setLoading(false); return; }

    const [appts, plans, cons, procs] = await Promise.all([
      supabase.from('appointments').select('*').in('patient_id', patientIds).order('appointment_date', { ascending: false }),
      supabase.from('treatment_plan_options').select('*').in('patient_id', patientIds).eq('status', 'finalized'),
      supabase.from('patient_consents').select('*, consent_templates(name)').in('patient_id', patientIds).eq('status', 'signed'),
      supabase.from('procedure_records').select('*').in('patient_id', patientIds).order('created_at', { ascending: false }),
    ]);

    setAppointments(appts.data || []);
    setTreatmentPlans(plans.data || []);
    setConsents(cons.data || []);
    setProcedures(procs.data || []);
    setLoading(false);
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center"><div className="animate-pulse text-muted-foreground">Loading...</div></div>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">My Health Portal</h1>
        <p className="text-sm text-muted-foreground">View your appointments, treatment plans, and records</p>
      </div>

      <Tabs defaultValue="appointments">
        <TabsList className="h-8">
          <TabsTrigger value="appointments" className="text-xs gap-1"><Calendar className="w-3 h-3" /> Appointments</TabsTrigger>
          <TabsTrigger value="plans" className="text-xs gap-1"><ClipboardList className="w-3 h-3" /> Treatment Plans</TabsTrigger>
          <TabsTrigger value="procedures" className="text-xs gap-1"><Stethoscope className="w-3 h-3" /> Procedures</TabsTrigger>
          <TabsTrigger value="consents" className="text-xs gap-1"><FileText className="w-3 h-3" /> Consents</TabsTrigger>
        </TabsList>

        <TabsContent value="appointments" className="space-y-2">
          {appointments.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No appointments</p></Card>}
          {appointments.map(a => (
            <Card key={a.id}>
              <CardContent className="p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{format(new Date(a.appointment_date), 'dd/MM/yyyy')} at {a.start_time?.substring(0, 5)}</p>
                    <p className="text-xs text-muted-foreground capitalize">{a.type} • {a.duration_minutes}min</p>
                  </div>
                  <Badge variant="outline" className="text-xs capitalize">{a.status}</Badge>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="plans" className="space-y-2">
          {treatmentPlans.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No finalized treatment plans</p></Card>}
          {treatmentPlans.map(p => (
            <Card key={p.id}>
              <CardContent className="p-3">
                <p className="text-sm font-medium">{p.option_name}</p>
                {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
                {p.total_estimate && <p className="text-xs font-medium mt-1">Estimate: ₹{p.total_estimate?.toLocaleString()}</p>}
                <div className="flex gap-1 mt-1 flex-wrap">
                  {((p.procedures as any[]) || []).map((proc: any, i: number) => (
                    <Badge key={i} variant="secondary" className="text-[9px]">{proc.procedure_name}</Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="procedures" className="space-y-2">
          {procedures.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No procedures</p></Card>}
          {procedures.map(proc => (
            <Card key={proc.id}>
              <CardContent className="p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{proc.procedure_name}</p>
                    {proc.tooth_numbers?.length > 0 && <p className="text-xs text-muted-foreground">Teeth: {proc.tooth_numbers.join(', ')}</p>}
                    <span className="text-[10px] text-muted-foreground">{format(new Date(proc.created_at), 'dd/MM/yyyy HH:mm')}</span>
                  </div>
                  <Badge variant="outline" className="text-xs capitalize">{proc.status}</Badge>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="consents" className="space-y-2">
          {consents.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No signed consents</p></Card>}
          {consents.map(c => (
            <Card key={c.id}>
              <CardContent className="p-3">
                <p className="text-sm font-medium">{c.consent_templates?.name || 'Consent Form'}</p>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant="default" className="text-[9px]">Signed</Badge>
                  {c.signed_at && <span className="text-[10px] text-muted-foreground">{format(new Date(c.signed_at), 'dd/MM/yyyy HH:mm')}</span>}
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}
