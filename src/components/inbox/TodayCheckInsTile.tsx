/**
 * TodayCheckInsTile — front-desk-friendly tile for the Inbox / Action Center.
 *
 * Shows a live count of today's appointments, how many are checked in, and a
 * jump link to the Kiosk + Calendar. Renders only for roles that handle
 * front-desk work (receptionist / coordinator / admin).
 */
import { useEffect, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Calendar, ScanLine, UserCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';

export default function TodayCheckInsTile() {
  const { isAdmin, isReceptionist, isCoordinator } = useRole();
  const visible = isAdmin || isReceptionist || isCoordinator;

  const [counts, setCounts] = useState({ total: 0, checkedIn: 0, awaiting: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    const today = new Date().toISOString().slice(0, 10);

    const load = async () => {
      const { data } = await supabase
        .from('appointments')
        .select('id, status, checked_in_at')
        .eq('appointment_date', today);
      if (!alive) return;
      const rows = data ?? [];
      setCounts({
        total: rows.length,
        checkedIn: rows.filter((r) => r.checked_in_at).length,
        awaiting: rows.filter((r) => ['scheduled', 'confirmed'].includes(r.status || '')).length,
      });
      setLoading(false);
    };
    load();

    const ch = supabase
      .channel('today-checkins')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, load)
      .subscribe();

    return () => { alive = false; supabase.removeChannel(ch); };
  }, [visible]);

  if (!visible || (loading && counts.total === 0)) return null;

  return (
    <Card className="p-3 flex items-center gap-3 bg-gradient-to-r from-primary/5 to-transparent">
      <div className="rounded-md bg-primary/10 p-2 text-primary">
        <Calendar className="h-4 w-4" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-medium">Today's check-ins</div>
        <div className="text-[11px] text-muted-foreground flex items-center gap-2 mt-0.5">
          <span className="inline-flex items-center gap-1">
            <UserCheck className="h-3 w-3 text-emerald-600" />
            {counts.checkedIn}/{counts.total} checked in
          </span>
          <span className="text-muted-foreground/50">·</span>
          <span>{counts.awaiting} awaiting</span>
        </div>
      </div>
      <Button asChild size="sm" variant="outline" className="h-7 text-xs">
        <Link to="/appointments">Calendar</Link>
      </Button>
      <Button asChild size="sm" className="h-7 text-xs">
        <Link to="/kiosk">
          <ScanLine className="h-3 w-3 mr-1" /> Kiosk
        </Link>
      </Button>
    </Card>
  );
}
