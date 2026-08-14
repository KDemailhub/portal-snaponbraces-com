import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Search, X, Stethoscope, FileText, Package, Receipt, ClipboardList, Sparkles } from 'lucide-react';

interface ResultRow {
  id: string;
  type: 'patient' | 'case_item' | 'plan' | 'job' | 'invoice' | 'note';
  title: string;
  subtitle?: string;
  meta?: string;
  patient_id?: string;
  navigate_to: string;
  match_reason?: string;
}

const TYPE_META = {
  patient: { icon: Stethoscope, label: 'Project', tone: 'bg-primary/10 text-primary' },
  case_item: { icon: ClipboardList, label: 'Case Item', tone: 'bg-accent/30 text-accent-foreground' },
  plan: { icon: FileText, label: 'Plan', tone: 'bg-secondary text-secondary-foreground' },
  job: { icon: Package, label: 'Production', tone: 'bg-muted text-muted-foreground' },
  invoice: { icon: Receipt, label: 'Invoice', tone: 'bg-primary/10 text-primary' },
  note: { icon: FileText, label: 'Note', tone: 'bg-accent/20 text-accent-foreground' },
} as const;

function parseTeeth(input: string): string[] {
  return input.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
}

export default function GlobalSearch() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [text, setText] = useState(params.get('text') ?? '');
  const [teeth, setTeeth] = useState(params.get('teeth') ?? '');
  const [tag, setTag] = useState(params.get('tag') ?? '');
  const [shade, setShade] = useState(params.get('shade') ?? '');
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [tab, setTab] = useState('all');

  const teethList = useMemo(() => parseTeeth(teeth), [teeth]);

  const runSearch = async () => {
    setLoading(true);
    const out: ResultRow[] = [];
    const q = text.trim();
    const shadeQ = shade.trim();
    const tagQ = tag.trim();

    try {
      // Patients
      if (q.length >= 2) {
        const { data } = await supabase.from('patients')
          .select('id, patient_name, patient_id_label, doctor_name, clinic_name')
          .is('archived_at', null)
          .or(`patient_name.ilike.%${q}%,patient_id_label.ilike.%${q}%,doctor_name.ilike.%${q}%,clinic_name.ilike.%${q}%`)
          .limit(15);
        for (const p of data ?? []) {
          out.push({
            id: p.id, type: 'patient',
            title: p.patient_name,
            subtitle: [p.patient_id_label, p.doctor_name && `Dr. ${p.doctor_name}`, p.clinic_name].filter(Boolean).join(' · '),
            patient_id: p.id,
            navigate_to: `/patient/${p.id}`,
            match_reason: 'name match',
          });
        }
      }

      // Case request items: shade / teeth / item name
      const itemFilters: string[] = [];
      if (q.length >= 2) itemFilters.push(`item_name.ilike.%${q}%`);
      if (shadeQ) itemFilters.push(`parameters->>shade.ilike.%${shadeQ}%`);
      if (itemFilters.length || teethList.length) {
        let qb = supabase.from('case_request_items')
          .select('id, item_name, parameters, tooth_selection, case_request_id, case_requests!inner(id, patient_id, patient_name, display_id, request_type)')
          .limit(20);
        if (itemFilters.length) qb = qb.or(itemFilters.join(','));
        const { data } = await qb;
        for (const it of (data as any[]) ?? []) {
          const ts = Array.isArray(it.tooth_selection) ? it.tooth_selection.map(String) :
            (it.tooth_selection && typeof it.tooth_selection === 'object' ? Object.values(it.tooth_selection).flat().map(String) : []);
          if (teethList.length && !teethList.some(t => ts.includes(t))) continue;
          const cr = it.case_requests;
          const reasons: string[] = [];
          if (shadeQ && (it.parameters?.shade ?? '').toString().toLowerCase().includes(shadeQ.toLowerCase())) reasons.push(`shade ${it.parameters.shade}`);
          if (teethList.length) reasons.push(`teeth ${teethList.filter(t => ts.includes(t)).join(',')}`);
          if (q && it.item_name?.toLowerCase().includes(q.toLowerCase())) reasons.push('name');
          out.push({
            id: it.id, type: 'case_item',
            title: it.item_name,
            subtitle: `${cr?.display_id ?? cr?.id?.slice(0, 8)} · ${cr?.patient_name} · ${cr?.request_type}`,
            meta: ts.length ? `Teeth: ${ts.join(', ')}` : undefined,
            patient_id: cr?.patient_id,
            navigate_to: cr?.patient_id ? `/patient/${cr.patient_id}?tab=cases` : `/submitted-cases`,
            match_reason: reasons.join(' · '),
          });
        }
      }

      // Treatment plans
      if (q.length >= 2) {
        const { data } = await supabase.from('treatment_plans' as never)
          .select('id, title, patient_id, status, plan_type')
          .ilike('title', `%${q}%`)
          .limit(10) as any;
        for (const p of data ?? []) {
          out.push({
            id: p.id, type: 'plan',
            title: p.title || 'Treatment Plan',
            subtitle: `${p.plan_type ?? 'plan'} · ${p.status ?? ''}`,
            patient_id: p.patient_id,
            navigate_to: `/plan/${p.id}`,
            match_reason: 'title',
          });
        }
      }

      // Production jobs
      if (q.length >= 2) {
        const { data } = await supabase.from('production_jobs')
          .select('id, display_id, job_type, material, current_stage, status, patient_id')
          .or(`display_id.ilike.%${q}%,job_type.ilike.%${q}%,material.ilike.%${q}%`)
          .limit(10);
        for (const j of data ?? []) {
          out.push({
            id: j.id, type: 'job',
            title: `${j.display_id ?? j.id.slice(0, 8)} — ${j.job_type}`,
            subtitle: `${j.material ?? ''} · ${j.current_stage ?? ''} · ${j.status}`,
            patient_id: j.patient_id ?? undefined,
            navigate_to: `/production/${j.id}`,
            match_reason: 'job',
          });
        }
      }

      // Invoices
      if (q.length >= 2) {
        const { data } = await supabase.from('invoices')
          .select('id, display_id, invoice_number, patient_name, patient_id, status, amount_usd')
          .eq('is_deleted', false)
          .or(`display_id.ilike.%${q}%,invoice_number.ilike.%${q}%,patient_name.ilike.%${q}%`)
          .limit(10);
        for (const inv of data ?? []) {
          out.push({
            id: inv.id, type: 'invoice',
            title: `${inv.display_id ?? inv.invoice_number ?? inv.id.slice(0, 8)} — ${inv.patient_name}`,
            subtitle: `${inv.status} · $${Number(inv.amount_usd ?? 0).toFixed(2)}`,
            patient_id: inv.patient_id ?? undefined,
            navigate_to: `/billing/${inv.id}`,
            match_reason: 'invoice',
          });
        }
      }

      // Clinical notes
      if (q.length >= 3) {
        const { data } = await supabase.from('clinical_notes')
          .select('id, patient_id, assessment, subjective, note_type, created_at')
          .or(`assessment.ilike.%${q}%,subjective.ilike.%${q}%,objective.ilike.%${q}%`)
          .limit(8);
        for (const n of data ?? []) {
          out.push({
            id: n.id, type: 'note',
            title: `${(n.note_type ?? 'soap').toUpperCase()} note`,
            subtitle: (n.assessment ?? n.subjective ?? '').slice(0, 100),
            patient_id: n.patient_id,
            navigate_to: `/clinical-notes/${n.patient_id}`,
            match_reason: 'note text',
          });
        }
      }

      // Asset tag search
      if (tagQ) {
        const { data } = await supabase.from('assets')
          .select('id, original_name, tags, related_id, case_id, file_url')
          .contains('tags', [tagQ])
          .limit(10);
        for (const a of data ?? []) {
          out.push({
            id: a.id, type: 'case_item',
            title: a.original_name ?? 'Asset',
            subtitle: `tags: ${(a.tags ?? []).join(', ')}`,
            navigate_to: `/assets`,
            match_reason: `tag #${tagQ}`,
          });
        }
      }
    } finally {
      setRows(out);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (text || teeth || tag || shade) runSearch();
  }, []); // eslint-disable-line

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (text) next.text = text;
    if (teeth) next.teeth = teeth;
    if (tag) next.tag = tag;
    if (shade) next.shade = shade;
    setParams(next);
    runSearch();
  };

  const clear = () => {
    setText(''); setTeeth(''); setTag(''); setShade('');
    setParams({});
    setRows([]);
  };

  const filtered = tab === 'all' ? rows : rows.filter(r => r.type === tab);

  const counts = rows.reduce<Record<string, number>>((acc, r) => {
    acc[r.type] = (acc[r.type] ?? 0) + 1;
    return acc;
  }, {});

  const findSimilar = (r: ResultRow) => {
    if (r.type === 'case_item') {
      // re-use current shade/teeth from URL or row
      const next: Record<string, string> = {};
      if (shade) next.shade = shade;
      if (teeth) next.teeth = teeth;
      setParams(next);
      runSearch();
    } else if (r.patient_id) {
      navigate(`/patient/${r.patient_id}`);
    }
  };

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-6xl">
      <div className="flex items-center gap-2 mb-4">
        <Search className="w-5 h-5 text-primary" />
        <h1 className="text-2xl font-semibold">Global Search</h1>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Search across projects, case items, plans, production jobs, invoices and notes. Filter by tooth numbers, shade, or tag.
      </p>

      <Card className="p-4 mb-4">
        <form onSubmit={submit} className="grid gap-3 md:grid-cols-[1fr_180px_140px_140px_auto]">
          <Input placeholder="Free text (name, doctor, item, note...)" value={text} onChange={e => setText(e.target.value)} />
          <Input placeholder="Teeth (e.g. 14,15)" value={teeth} onChange={e => setTeeth(e.target.value)} />
          <Input placeholder="Shade (A2)" value={shade} onChange={e => setShade(e.target.value)} />
          <Input placeholder="Tag (#intraoral)" value={tag} onChange={e => setTag(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" disabled={loading}>
              <Search className="w-4 h-4 mr-1" /> Search
            </Button>
            {(text || teeth || tag || shade) && (
              <Button type="button" variant="outline" onClick={clear}>
                <X className="w-4 h-4" />
              </Button>
            )}
          </div>
        </form>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="all">All <Badge variant="secondary" className="ml-2">{rows.length}</Badge></TabsTrigger>
          {Object.entries(TYPE_META).map(([k, m]) => (
            <TabsTrigger key={k} value={k}>
              {m.label} <Badge variant="secondary" className="ml-2">{counts[k] ?? 0}</Badge>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={tab} className="mt-4 space-y-2">
          {loading && <div className="text-sm text-muted-foreground py-8 text-center">Searching…</div>}
          {!loading && filtered.length === 0 && (
            <div className="text-sm text-muted-foreground py-12 text-center">
              No results. Try a name, tooth number, shade, or tag.
            </div>
          )}
          {filtered.map(r => {
            const meta = TYPE_META[r.type];
            const Icon = meta.icon;
            return (
              <Card key={`${r.type}-${r.id}`} className="p-3 flex items-start gap-3 hover:bg-accent/30 transition-colors cursor-pointer"
                onClick={() => navigate(r.navigate_to)}>
                <div className={`p-2 rounded-md ${meta.tone}`}><Icon className="w-4 h-4" /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium truncate">{r.title}</span>
                    <Badge variant="outline" className="text-[10px]">{meta.label}</Badge>
                    {r.match_reason && <span className="text-xs text-muted-foreground">· {r.match_reason}</span>}
                  </div>
                  {r.subtitle && <div className="text-sm text-muted-foreground truncate">{r.subtitle}</div>}
                  {r.meta && <div className="text-xs text-muted-foreground mt-0.5">{r.meta}</div>}
                </div>
                {(r.type === 'case_item' || r.patient_id) && (
                  <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); findSimilar(r); }}>
                    <Sparkles className="w-3 h-3 mr-1" /> Similar
                  </Button>
                )}
              </Card>
            );
          })}
        </TabsContent>
      </Tabs>
    </div>
  );
}
