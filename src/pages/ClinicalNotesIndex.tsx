/**
 * ClinicalNotesIndex — entry surface for clinical notes. Lists recently-touched
 * patients and routes to /clinical-notes/:patientId.
 */
import { useEffect, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Stethoscope, ArrowRight, Search } from 'lucide-react';

interface Row { id: string; patient_name: string; updated_at: string; clinic_name: string | null }

export default function ClinicalNotesIndex() {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from('patients')
        .select('id, patient_name, updated_at, clinic_name')
        .order('updated_at', { ascending: false })
        .limit(50);
      if (!cancelled) {
        setRows((data ?? []) as Row[]);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const filtered = q.trim()
    ? rows.filter(r =>
        r.patient_name.toLowerCase().includes(q.toLowerCase()) ||
        (r.clinic_name?.toLowerCase().includes(q.toLowerCase()) ?? false))
    : rows;

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6 space-y-6">
      <header className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
          <Stethoscope className="h-3.5 w-3.5" /> Clinical Notes
        </div>
        <h1 className="text-2xl font-semibold">Choose a project to open notes</h1>
        <p className="text-sm text-muted-foreground">
          Findings, SOAP notes and clinical history are recorded per project.
        </p>
      </header>

      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter recent projects…" className="pl-9" />
      </div>

      <Card className="divide-y">
        {loading && <div className="p-6 text-center text-sm text-muted-foreground">Loading…</div>}
        {!loading && filtered.length === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">No projects match your search.</div>
        )}
        {filtered.map((r) => (
          <Link
            key={r.id}
            to={`/clinical-notes/${r.id}`}
            className="flex items-center gap-2 px-4 py-3 hover:bg-muted/40 transition-colors"
          >
            <div className="flex-1 min-w-0">
              <div className="font-medium truncate">{r.patient_name}</div>
              <div className="text-xs text-muted-foreground truncate">
                {r.clinic_name ?? 'No clinic'} · updated {new Date(r.updated_at).toLocaleDateString('en-GB')}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
          </Link>
        ))}
      </Card>
    </div>
  );
}
