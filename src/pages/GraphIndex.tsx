/**
 * GraphIndex — entry surface for the relational graph. Lists the most
 * recently-touched patients and routes to /case/:patientId (CaseGraph).
 */
import { useEffect, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Network, ArrowRight, Search, Workflow } from 'lucide-react';

interface Row { id: string; patient_name: string; updated_at: string; clinic_name: string | null }

export default function GraphIndex() {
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
    ? rows.filter(r => r.patient_name.toLowerCase().includes(q.toLowerCase()) || (r.clinic_name?.toLowerCase().includes(q.toLowerCase()) ?? false))
    : rows;

  return (
    <div className="mx-auto max-w-3xl p-6 space-y-6">
      <header className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
          <Network className="h-3.5 w-3.5" /> Relational Graph
        </div>
        <h1 className="text-2xl font-semibold">Choose a patient to explore</h1>
        <p className="text-sm text-muted-foreground">
          See how findings, plans, jobs, invoices and aligners connect — visually. Or say “show graph for Jane Doe” in the Command Hub.
        </p>
      </header>

      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter recent patients…"
          className="pl-9"
        />
      </div>

      <Card className="divide-y">
        {loading && <div className="p-6 text-center text-sm text-muted-foreground">Loading…</div>}
        {!loading && filtered.length === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">No patients match your search.</div>
        )}
        {filtered.map((r) => (
          <div key={r.id} className="flex items-center gap-2 px-4 py-3 hover:bg-muted/40 transition-colors">
            <div className="flex-1 min-w-0">
              <div className="font-medium truncate">{r.patient_name}</div>
              <div className="text-xs text-muted-foreground truncate">
                {r.clinic_name ?? 'No clinic'} · updated {new Date(r.updated_at).toLocaleDateString('en-GB')}
              </div>
            </div>
            <Link
              to={`/network/${r.id}`}
              className="inline-flex items-center gap-1 text-xs rounded-md border px-2 py-1 hover:bg-accent hover:text-accent-foreground"
              title="Open relationship network"
            >
              <Network className="h-3.5 w-3.5" /> Network
            </Link>
            <Link
              to={`/case/${r.id}`}
              className="inline-flex items-center gap-1 text-xs rounded-md border px-2 py-1 hover:bg-accent hover:text-accent-foreground"
              title="Open CareFlow timeline"
            >
              <Workflow className="h-3.5 w-3.5" /> CareFlow
              <ArrowRight className="h-3 w-3 ml-0.5" />
            </Link>
          </div>
        ))}
      </Card>
    </div>
  );
}
