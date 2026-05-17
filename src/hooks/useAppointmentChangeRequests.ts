/**
 * useAppointmentChangeRequests — counts pending / counter_proposed change
 * requests for a specific appointment and subscribes to realtime changes so
 * the inline badge auto-clears the moment staff acts on it (via the existing
 * appointment-change-decide loop + supersede_sibling_change_requests trigger).
 */
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export function useAppointmentChangeRequests(appointmentId: string | null | undefined) {
  const [count, setCount] = useState(0);
  const channelIdRef = useRef<string>(Math.random().toString(36).slice(2));

  useEffect(() => {
    if (!appointmentId) { setCount(0); return; }
    let alive = true;

    const load = async () => {
      const { count: c } = await supabase
        .from('appointment_change_requests')
        .select('id', { head: true, count: 'exact' })
        .eq('appointment_id', appointmentId)
        .in('status', ['pending', 'counter_proposed']);
      if (alive) setCount(c ?? 0);
    };
    load();

    const ch = supabase
      .channel(`acr-badge-${appointmentId}-${channelIdRef.current}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'appointment_change_requests', filter: `appointment_id=eq.${appointmentId}` },
        () => load())
      .subscribe();

    return () => { alive = false; supabase.removeChannel(ch); };
  }, [appointmentId]);

  return count;
}
