import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { User, Link2, X } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

interface Match {
  id: string;
  patient_name: string;
  patient_age: number | null;
  patient_sex: string | null;
  clinic_name: string | null;
  doctor_name: string | null;
  updated_at: string;
  active_phases?: number;
}

interface Props {
  query: string;
  selectedPatientId: string | null;
  onLink: (patient: Match) => void;
  onUnlink: () => void;
}

/**
 * Inline live-search resolver. As the user types Patient Name elsewhere,
 * this component shows matching existing patients to prevent duplicates.
 */
export default function PatientResolver({ query, selectedPatientId, onLink, onUnlink }: Props) {
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => { setDismissed(false); }, [query]);

  useEffect(() => {
    if (selectedPatientId) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) { setMatches([]); return; }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      const { data } = await supabase
        .from('patients')
        .select('id, patient_name, patient_age, patient_sex, clinic_name, doctor_name, updated_at')
        .ilike('patient_name', `%${trimmed}%`)
        .order('updated_at', { ascending: false })
        .limit(5);
      if (cancelled) return;

      if (data && data.length) {
        // Fetch active phase counts in parallel
        const ids = data.map(p => p.id);
        const { data: phases } = await supabase
          .from('phases')
          .select('patient_id, status')
          .in('patient_id', ids)
          .eq('is_deleted', false);
        const counts: Record<string, number> = {};
        (phases || []).forEach(p => {
          if (p.status === 'active') counts[p.patient_id] = (counts[p.patient_id] || 0) + 1;
        });
        setMatches(data.map(p => ({ ...p, active_phases: counts[p.id] || 0 })));
      } else {
        setMatches([]);
      }
      setLoading(false);
    }, 300);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, selectedPatientId]);

  if (selectedPatientId) {
    return (
      <Card className="mt-2 p-3 bg-primary/5 border-primary/30 flex items-center gap-2">
        <Link2 className="h-4 w-4 text-primary shrink-0" />
        <p className="text-sm flex-1">Linked to existing project. Submission will append to this patient's record.</p>
        <Button variant="ghost" size="sm" onClick={onUnlink} className="h-7">
          <X className="h-3.5 w-3.5 mr-1" /> Unlink
        </Button>
      </Card>
    );
  }

  if (dismissed || matches.length === 0) return null;

  return (
    <Card className="mt-2 p-2 border-dashed">
      <div className="flex items-center justify-between mb-2 px-1">
        <p className="text-xs text-muted-foreground">
          {loading ? 'Searching…' : `${matches.length} existing project${matches.length > 1 ? 's' : ''} found`}
        </p>
        <button onClick={() => setDismissed(true)} className="text-xs text-muted-foreground hover:text-foreground">
          No, new patient
        </button>
      </div>
      <div className="space-y-1">
        {matches.map(m => (
          <button
            key={m.id}
            type="button"
            onClick={() => onLink(m)}
            className="w-full text-left flex items-center gap-2 p-2 rounded-md hover:bg-accent transition-colors"
          >
            <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
              <User className="h-4 w-4 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-medium text-sm truncate">{m.patient_name}</p>
                {m.patient_age && <span className="text-xs text-muted-foreground">{m.patient_age}y</span>}
                {m.active_phases ? (
                  <Badge variant="secondary" className="text-xs h-5">{m.active_phases} active</Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {[m.clinic_name, m.doctor_name].filter(Boolean).join(' · ')} · updated {formatDistanceToNow(new Date(m.updated_at), { addSuffix: true })}
              </p>
            </div>
            <Link2 className="h-3.5 w-3.5 text-primary shrink-0" />
          </button>
        ))}
      </div>
    </Card>
  );
}
