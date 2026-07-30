/**
 * RelationshipNetwork — radial SVG visualisation of every entity that hangs
 * off a single project (patient). Built without extra deps; nodes are real
 * RelationalChips so click → preview drawer, ⌘/shift-click → deep link, all
 * RLS-respecting via the same Supabase queries the rest of the app uses.
 *
 * Groups (rings):
 *   • organisation  — clinic, lab, company
 *   • people        — doctor, primary user, secondary user, journey owner
 *   • clinical      — findings, treatment plans, phases
 *   • production    — jobs, device lots
 *   • commercial    — invoices, journeys
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { supabase } from '@/integrations/supabase/client';
import { useRelationalNav, type EntityType } from '@/hooks/useRelationalNav';
import { ENTITY_ICONS } from '@/components/RelationalChip';
import { Building2, Stethoscope, UserCircle2, Layers, Factory, Receipt, FileText, ClipboardList, Workflow, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, Eye, EyeOff, X, Download } from 'lucide-react';

type GroupKey = 'organisation' | 'people' | 'clinical' | 'production' | 'commercial';

interface GraphNode {
  key: string;                 // unique within graph
  group: GroupKey;
  label: string;
  sub?: string;
  /** entity type for navigation; omitted for synthetic nodes (clinic name w/o id) */
  entityType?: EntityType;
  entityId?: string;
  /** override icon */
  icon?: LucideIcon;
}

interface GraphEdge { from: string; to: string; rel?: string }

const GROUP_META: Record<GroupKey, { label: string; color: string; ring: number }> = {
  organisation: { label: 'Organisation', color: 'hsl(var(--chart-1, 220 70% 50%))', ring: 1 },
  people:       { label: 'People',       color: 'hsl(var(--chart-2, 280 60% 55%))', ring: 2 },
  clinical:     { label: 'Clinical',     color: 'hsl(var(--chart-3, 160 60% 45%))', ring: 3 },
  production:   { label: 'Production',   color: 'hsl(var(--chart-4, 30 80% 55%))',  ring: 4 },
  commercial:   { label: 'Commercial',   color: 'hsl(var(--chart-5, 0 70% 55%))',   ring: 5 },
};

interface Props { patientId: string }

export default function RelationshipNetwork({ patientId }: Props) {
  const { openPreview } = useRelationalNav();
  const { can } = usePermissions();
  // Module-level gates layered on top of RLS. RLS is still the source of
  // truth server-side; this just hides nodes a user has no business seeing
  // in the visual map (e.g. lab tech without `invoicing.view` shouldn't
  // see invoice bubbles even if the row is RLS-readable for case context).
  const showClinical   = can('clinical', 'view');
  const showProduction = can('production', 'view') || can('design', 'view') || can('dispatch', 'view');
  const showInvoices   = can('invoicing', 'view') || can('finance', 'view');
  const showJourneys   = can('crm', 'view') || can('clinical', 'view');
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [center, setCenter] = useState<{ id: string; label: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [hovered, setHovered] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showLabels, setShowLabels] = useState(true);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const downloadSvg = () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `network-${center?.label ?? 'project'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      const [p, plans, findings, jobs, invoices, journeys, lots, links] = await Promise.all([
        supabase.from('patients')
          .select('id, patient_name, clinic_name, lab_name, company_name, doctor_name, primary_user_id, secondary_user_id')
          .eq('id', patientId).maybeSingle(),
        showClinical ? supabase.from('treatment_plans')
          .select('id, plan_name, status, phases!inner(id, phase_name, patient_id)')
          .eq('phases.patient_id', patientId).eq('is_deleted', false).limit(40) : Promise.resolve({ data: [] as any[] }),
        showClinical ? supabase.from('clinical_findings')
          .select('id, finding_description, severity').eq('patient_id', patientId).eq('is_deleted', false).limit(40) : Promise.resolve({ data: [] as any[] }),
        showProduction ? supabase.from('production_jobs')
          .select('id, job_type, display_id, current_stage, status').eq('patient_id', patientId).eq('is_deleted', false).limit(40) : Promise.resolve({ data: [] as any[] }),
        showInvoices ? supabase.from('invoices')
          .select('id, invoice_number, status, balance_due, amount_usd, case_request_id').eq('patient_id', patientId).eq('is_deleted', false).or(EXCLUDE_ESTIMATES).limit(40) : Promise.resolve({ data: [] as any[] }),
        showJourneys ? supabase.from('journeys')
          .select('id, kind, status, owner_user_id').eq('patient_id', patientId).limit(20) : Promise.resolve({ data: [] as any[] }),
        showProduction ? supabase.from('device_lots')
          .select('id, device_type, device_subtype, status, patient_id').eq('patient_id', patientId).limit(20) : Promise.resolve({ data: [] as any[] }),
        supabase.from('entity_links')
          .select('from_kind, from_id, to_kind, to_id, rel_type')
          .or(`and(from_kind.eq.patient,from_id.eq.${patientId}),and(to_kind.eq.patient,to_id.eq.${patientId})`).limit(60),
      ]);
      if (cancelled) return;

      if (!p.data) { setLoading(false); return; }
      const patient = p.data;
      setCenter({ id: patient.id, label: patient.patient_name });

      const n: GraphNode[] = [];
      const e: GraphEdge[] = [];
      const CENTER = 'patient:' + patient.id;
      const add = (node: GraphNode) => { if (!n.find(x => x.key === node.key)) n.push(node); };

      // Organisation
      if (patient.clinic_name) {
        const k = `clinic:${patient.clinic_name}`;
        add({ key: k, group: 'organisation', label: patient.clinic_name, sub: 'Clinic', icon: Building2 });
        e.push({ from: CENTER, to: k, rel: 'at clinic' });
      }
      if (patient.lab_name) {
        const k = `lab:${patient.lab_name}`;
        add({ key: k, group: 'organisation', label: patient.lab_name, sub: 'Lab', icon: Building2 });
        e.push({ from: CENTER, to: k, rel: 'lab' });
      }
      if (patient.company_name) {
        const k = `company:${patient.company_name}`;
        add({ key: k, group: 'organisation', label: patient.company_name, sub: 'Company', icon: Building2 });
        e.push({ from: CENTER, to: k, rel: 'company' });
      }

      // People
      if (patient.doctor_name) {
        const k = `doctor:${patient.doctor_name}`;
        add({ key: k, group: 'people', label: patient.doctor_name, sub: 'Doctor', icon: Stethoscope });
        e.push({ from: CENTER, to: k, rel: 'treated by' });
      }
      const userIds = [patient.primary_user_id, patient.secondary_user_id].filter(Boolean) as string[];
      if (userIds.length) {
        const profRes: { data: { user_id: string; display_name: string | null; email: string | null }[] | null } =
          await supabase.from('profiles').select('user_id, display_name, email').in('user_id', userIds);
        (profRes.data ?? []).forEach((u) => {
          const k = `user:${u.user_id}`;
          add({ key: k, group: 'people', label: u.display_name || u.email || 'Team member', sub: u.user_id === patient.primary_user_id ? 'Primary owner' : 'Team', icon: UserCircle2 });
          e.push({ from: CENTER, to: k });
        });
      }

      // Clinical
      (findings.data ?? []).forEach((f: { id: string; finding_description: string | null; severity: string | null }) => {
        const k = `finding:${f.id}`;
        const label = (f.finding_description ?? 'Finding').slice(0, 40);
        add({ key: k, group: 'clinical', label, sub: f.severity || undefined, entityType: 'finding', entityId: f.id });
        e.push({ from: CENTER, to: k });
      });
      (plans.data ?? []).forEach((pl) => {
        const k = `plan:${pl.id}`;
        add({ key: k, group: 'clinical', label: pl.plan_name || 'Plan', sub: pl.status || undefined, entityType: 'plan', entityId: pl.id });
        e.push({ from: CENTER, to: k, rel: 'plan' });
      });

      // Production
      (jobs.data ?? []).forEach((j) => {
        const k = `prod:${j.id}`;
        add({ key: k, group: 'production', label: j.display_id || j.job_type || 'Job', sub: j.current_stage || j.status || undefined, entityType: 'production_job', entityId: j.id, icon: Factory });
        e.push({ from: CENTER, to: k });
      });
      (lots.data ?? []).forEach((l: { id: string; device_type: string | null; device_subtype: string | null; status: string | null }) => {
        const k = `lot:${l.id}`;
        const label = [l.device_type, l.device_subtype].filter(Boolean).join(' · ') || 'Device lot';
        add({ key: k, group: 'production', label, sub: l.status || undefined, icon: Layers });
        e.push({ from: CENTER, to: k });
      });

      // Commercial
      // Group invoices by case_request_id so a project with multiple cases
      // shows a "Case N" intermediate bubble parenting its invoices.
      const invByCase = new Map<string | null, typeof invoices.data>();
      (invoices.data ?? []).forEach((inv) => {
        const key = (inv as { case_request_id?: string | null }).case_request_id ?? null;
        const bucket = invByCase.get(key) ?? [];
        bucket.push(inv);
        invByCase.set(key, bucket);
      });
      const caseEntries = Array.from(invByCase.entries());
      const showCaseGrouping = caseEntries.length > 1
        || (caseEntries.length === 1 && caseEntries[0][0] != null && (caseEntries[0][1]?.length ?? 0) > 1);
      caseEntries.forEach(([caseId, list], idx) => {
        let parentKey = CENTER;
        if (showCaseGrouping) {
          parentKey = caseId ? `caseGroup:${caseId}` : `caseGroup:general`;
          add({
            key: parentKey, group: 'commercial',
            label: caseId ? `Case #${idx + 1}` : 'General',
            sub: `${list?.length ?? 0} invoice${(list?.length ?? 0) === 1 ? '' : 's'}`,
            entityType: caseId ? 'case' : undefined,
            entityId: caseId ?? undefined,
            icon: FileText,
          });
          e.push({ from: CENTER, to: parentKey, rel: 'case' });
        }
        (list ?? []).forEach((inv) => {
          const k = `inv:${inv.id}`;
          const balance = Number((inv as { balance_due?: number }).balance_due ?? (inv as { amount_usd?: number }).amount_usd ?? 0);
          add({ key: k, group: 'commercial', label: inv.invoice_number || 'Invoice',
                sub: balance > 0 ? `Bal $${balance.toFixed(0)}` : inv.status || undefined,
                entityType: 'invoice', entityId: inv.id, icon: Receipt });
          e.push({ from: parentKey, to: k });
        });
      });
      (journeys.data ?? []).forEach((j) => {
        const k = `journey:${j.id}`;
        add({ key: k, group: 'commercial', label: j.kind || 'Journey', sub: j.status || undefined, icon: Workflow });
        e.push({ from: CENTER, to: k });
      });

      // Cross-entity links via entity_links (lateral edges between non-patient nodes)
      (links.data ?? []).forEach((l) => {
        if (l.from_kind === 'patient' && l.from_id === patientId) {
          const k = `${l.to_kind}:${l.to_id}`;
          if (n.find(x => x.key === k)) e.push({ from: CENTER, to: k, rel: l.rel_type });
        } else if (l.to_kind === 'patient' && l.to_id === patientId) {
          const k = `${l.from_kind}:${l.from_id}`;
          if (n.find(x => x.key === k)) e.push({ from: k, to: CENTER, rel: l.rel_type });
        }
      });

      setNodes(n);
      setEdges(e);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [patientId, showClinical, showProduction, showInvoices, showJourneys]);

  // Compute polar positions per group
  const layout = useMemo(() => {
    const W = 960, H = 640, cx = W / 2, cy = H / 2;
    const ringR: Record<GroupKey, number> = { organisation: 130, people: 200, clinical: 260, production: 285, commercial: 305 };
    const positions = new Map<string, { x: number; y: number }>();
    positions.set('patient:' + (center?.id ?? ''), { x: cx, y: cy });

    (Object.keys(ringR) as GroupKey[]).forEach((g) => {
      const ns = nodes.filter((n) => n.group === g);
      const r = ringR[g];
      const arcStart = -Math.PI / 2;       // start at top
      const arcEnd = arcStart + Math.PI * 2;
      const total = Math.max(ns.length, 1);
      ns.forEach((node, i) => {
        const t = total === 1 ? 0.25 : i / total;
        const angle = arcStart + (arcEnd - arcStart) * t;
        positions.set(node.key, { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
      });
    });
    return { positions, W, H, cx, cy };
  }, [nodes, center?.id]);

  if (loading) return <div className="p-8 text-center text-sm text-muted-foreground">Building relationship map…</div>;
  if (!center) return <div className="p-8 text-center text-sm text-muted-foreground">Project not found or access denied.</div>;

  const CENTER_KEY = 'patient:' + center.id;
  const centerPos = layout.positions.get(CENTER_KEY)!;
  const q = search.trim().toLowerCase();
  const matches = (n: GraphNode) => !q || n.label.toLowerCase().includes(q) || (n.sub?.toLowerCase().includes(q) ?? false) || n.group.includes(q);
  const matchedKeys = new Set(q ? nodes.filter(matches).map(n => n.key) : []);

  return (
    <div ref={wrapRef} className="relative w-full overflow-auto rounded-lg border bg-card/40">
      {/* Toolbar */}
      <div className="flex items-center gap-2 p-2 border-b bg-background/70 sticky top-0 z-10">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search nodes…"
            className="h-8 pl-7 pr-7 text-xs"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {q && (
          <span className="text-xs text-muted-foreground">{matchedKeys.size} match{matchedKeys.size === 1 ? '' : 'es'}</span>
        )}
        <Button variant="outline" size="sm" className="h-8 ml-auto gap-1.5" onClick={() => setShowLabels(v => !v)}>
          {showLabels ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          <span className="text-xs">{showLabels ? 'Hide names' : 'Show names'}</span>
        </Button>
        <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={downloadSvg}>
          <Download className="h-3.5 w-3.5" />
          <span className="text-xs">SVG</span>
        </Button>
      </div>

      <svg ref={svgRef} viewBox={`0 0 ${layout.W} ${layout.H}`} className="w-full h-auto max-h-[78vh]">
        {/* Ring guides */}
        {([130, 200, 260, 285, 305]).map((r) => (
          <circle key={r} cx={layout.cx} cy={layout.cy} r={r} fill="none" stroke="hsl(var(--border))" strokeDasharray="2 4" strokeWidth={0.5} opacity={0.6} />
        ))}

        {/* Edges */}
        {edges.map((ed, i) => {
          const a = layout.positions.get(ed.from); const b = layout.positions.get(ed.to);
          if (!a || !b) return null;
          const highlighted = hovered && (ed.from === hovered || ed.to === hovered);
          return (
            <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke={highlighted ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
              strokeOpacity={highlighted ? 0.9 : 0.25}
              strokeWidth={highlighted ? 1.5 : 0.75} />
          );
        })}

        {/* Center node */}
        <g transform={`translate(${centerPos.x}, ${centerPos.y})`} className="cursor-pointer"
           onClick={() => openPreview('patient', center.id)}>
          <circle r={42} fill="hsl(var(--primary))" stroke="hsl(var(--primary))" strokeOpacity={0.3} strokeWidth={8} />
          <text textAnchor="middle" dy={4} className="fill-primary-foreground text-[11px] font-semibold" style={{ pointerEvents: 'none' }}>
            {center.label.length > 14 ? center.label.slice(0, 13) + '…' : center.label}
          </text>
          <text textAnchor="middle" dy={18} className="fill-primary-foreground/70 text-[8px] uppercase tracking-wider" style={{ pointerEvents: 'none' }}>
            Project
          </text>
        </g>

        {/* Other nodes */}
        {nodes.map((node) => {
          const pos = layout.positions.get(node.key); if (!pos) return null;
          const meta = GROUP_META[node.group];
          const Icon = node.icon ?? (node.entityType ? ENTITY_ICONS[node.entityType] : Layers);
          const isHover = hovered === node.key;
          const dim = (hovered && !isHover) || (q && !matchedKeys.has(node.key));
          const highlight = q && matchedKeys.has(node.key);
          return (
            <g key={node.key}
               transform={`translate(${pos.x}, ${pos.y})`}
               className={cn('cursor-pointer transition-opacity', dim && 'opacity-25')}
               onPointerEnter={() => setHovered(node.key)}
               onPointerLeave={() => setHovered(null)}
               onClick={() => { if (node.entityType && node.entityId) openPreview(node.entityType, node.entityId); }}>
              <circle r={isHover || highlight ? 22 : 18} fill="hsl(var(--card))" stroke={highlight ? 'hsl(var(--primary))' : meta.color} strokeWidth={isHover || highlight ? 2.5 : 1.5} />
              <foreignObject x={-9} y={-9} width={18} height={18} style={{ pointerEvents: 'none' }}>
                <Icon className="h-4 w-4" style={{ color: meta.color }} />
              </foreignObject>
              {(showLabels || isHover || highlight) && (
                <>
                  <text textAnchor="middle" y={36} className="fill-foreground text-[9.5px] font-medium" style={{ pointerEvents: 'none' }}>
                    {node.label.length > 18 ? node.label.slice(0, 17) + '…' : node.label}
                  </text>
                  {node.sub && (
                    <text textAnchor="middle" y={47} className="fill-muted-foreground text-[8px]" style={{ pointerEvents: 'none' }}>
                      {node.sub.length > 22 ? node.sub.slice(0, 21) + '…' : node.sub}
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 p-3 border-t bg-background/60 text-xs">
        {(Object.keys(GROUP_META) as GroupKey[]).map((g) => {
          const count = nodes.filter((n) => n.group === g).length;
          return (
            <div key={g} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: GROUP_META[g].color }} />
              <span className="font-medium">{GROUP_META[g].label}</span>
              <span className="text-muted-foreground">· {count}</span>
            </div>
          );
        })}
        <div className="ml-auto text-muted-foreground">
          Filtered by your role &amp; RLS · Hover to focus · Click to preview
        </div>
      </div>
    </div>
  );
}
