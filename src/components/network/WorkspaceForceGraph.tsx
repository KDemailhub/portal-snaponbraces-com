/**
 * WorkspaceForceGraph — INEO-Connect-style force-directed map of the whole
 * workspace. Nodes are projects/clinics/labs/doctors/jobs/invoices/inventory/
 * inbox items pulled with the same RLS-bound queries as the legacy radial
 * view; edges come from real foreign keys (patient_id, clinic_name, etc.)
 * and `entity_links`. Drag a node to reposition; double-click to pin/unpin;
 * wheel to zoom; drag the canvas to pan.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { useRelationalNav, type EntityType } from '@/hooks/useRelationalNav';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide,
  type Simulation, type SimulationNodeDatum, type SimulationLinkDatum,
} from 'd3-force';
import {
  Search, X, Eye, EyeOff, ZoomIn, ZoomOut, Maximize2,
  Building2, Stethoscope, Factory, Receipt, Package, Inbox as InboxIcon,
  FolderKanban, UserCircle2, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type Ring = 'workspace' | 'projects' | 'clinics' | 'labs' | 'doctors' | 'production' | 'billing' | 'inventory' | 'inbox';

interface GNode extends SimulationNodeDatum {
  id: string;
  ring: Ring;
  label: string;
  sub?: string;
  route?: string;
  preview?: { type: EntityType; id: string };
  pinned?: boolean;
  radius: number;
}
interface GLink extends SimulationLinkDatum<GNode> { rel?: string }

const RING_META: Record<Ring, { color: string; icon: LucideIcon; route: string; label: string }> = {
  workspace:  { color: 'hsl(var(--primary))',                       icon: FolderKanban, route: '/',           label: 'Workspace'  },
  projects:   { color: 'hsl(var(--primary))',                       icon: FolderKanban, route: '/',           label: 'Projects'   },
  clinics:    { color: 'hsl(var(--chart-1, 220 70% 50%))',          icon: Building2,    route: '/crm',        label: 'Clinics'    },
  labs:       { color: 'hsl(var(--chart-1, 200 70% 45%))',          icon: Building2,    route: '/crm',        label: 'Labs'       },
  doctors:    { color: 'hsl(var(--chart-2, 280 60% 55%))',          icon: Stethoscope,  route: '/crm',        label: 'Doctors'    },
  production: { color: 'hsl(var(--chart-4, 30 80% 55%))',           icon: Factory,      route: '/production', label: 'Production' },
  billing:    { color: 'hsl(var(--chart-5, 0 70% 55%))',            icon: Receipt,      route: '/billing',    label: 'Billing'    },
  inventory:  { color: 'hsl(var(--chart-3, 160 60% 45%))',          icon: Package,      route: '/inventory',  label: 'Inventory'  },
  inbox:      { color: 'hsl(var(--muted-foreground))',              icon: InboxIcon,    route: '/inbox',      label: 'Inbox'      },
};

const PER_RING = 14;
const W = 1200, H = 760;

export default function WorkspaceForceGraph() {
  const navigate = useNavigate();
  const { can } = usePermissions();
  const { openPreview } = useRelationalNav();
  const seeCrm        = can('crm', 'view');
  const seeProduction = can('production', 'view') || can('design', 'view') || can('dispatch', 'view');
  const seeBilling    = can('invoicing', 'view') || can('finance', 'view');
  const seeInventory  = can('inventory', 'view');

  const [nodes, setNodes] = useState<GNode[]>([]);
  const [links, setLinks] = useState<GLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [hover, setHover] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showLabels, setShowLabels] = useState(true);
  const [view, setView] = useState({ x: W / 2, y: H / 2, k: 1 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const simRef = useRef<Simulation<GNode, GLink> | null>(null);
  const dragRef = useRef<{ id: string; px: number; py: number } | null>(null);
  const panRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [, forceTick] = useState(0);

  // ---- Load data ---------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const empty = Promise.resolve({ data: [] as Array<Record<string, unknown>> });
    (async () => {
      const [projects, jobs, invoices, inv, inbox] = await Promise.all([
        supabase.from('patients')
          .select('id, patient_name, clinic_name, lab_name, doctor_name, updated_at')
          .is('archived_at', null).order('updated_at', { ascending: false }).limit(PER_RING),
        seeProduction ? supabase.from('production_jobs')
          .select('id, display_id, job_type, current_stage, status, patient_id')
          .eq('is_deleted', false).order('updated_at', { ascending: false }).limit(PER_RING) : empty,
        seeBilling ? supabase.from('invoices')
          .select('id, invoice_number, status, balance_due, patient_id')
          .eq('is_deleted', false).or(EXCLUDE_ESTIMATES).order('updated_at', { ascending: false }).limit(PER_RING) : empty,
        seeInventory ? supabase.from('inventory_items')
          .select('id, name, sku, quantity_on_hand').order('updated_at', { ascending: false }).limit(PER_RING) : empty,
        supabase.rpc('get_my_inbox' as never, { _limit: PER_RING } as never).then(
          (r: { data: unknown }) => ({ data: Array.isArray(r?.data) ? (r.data as Array<Record<string, unknown>>) : [] }),
          () => ({ data: [] as Array<Record<string, unknown>> }),
        ),
      ]);
      if (cancelled) return;

      const ns: GNode[] = [];
      const ls: GLink[] = [];
      const seen = new Set<string>();
      const add = (n: GNode) => { if (!seen.has(n.id)) { seen.add(n.id); ns.push(n); } };
      // Link children to their project only when that project node exists in
      // this (capped) slice — otherwise attach to the workspace anchor.
      const parentOf = (patientId: string | null | undefined) =>
        patientId && seen.has(`proj:${patientId}`) ? `proj:${patientId}` : 'workspace';
      // central workspace anchor
      add({ id: 'workspace', ring: 'workspace', label: 'Workspace', radius: 28, fx: W / 2, fy: H / 2 });

      const projectRows = (projects.data ?? []) as Array<{ id: string; patient_name: string; clinic_name: string|null; lab_name: string|null; doctor_name: string|null }>;
      projectRows.forEach((p) => {
        const id = `proj:${p.id}`;
        add({ id, ring: 'projects', label: p.patient_name, sub: p.clinic_name ?? undefined, radius: 14, route: `/patient/${p.id}`, preview: { type: 'patient', id: p.id } });
        ls.push({ source: 'workspace', target: id });
        if (seeCrm) {
          if (p.clinic_name) { const cid = `clinic:${p.clinic_name}`; add({ id: cid, ring: 'clinics', label: p.clinic_name, radius: 12, route: `/crm?q=${encodeURIComponent(p.clinic_name)}` }); ls.push({ source: id, target: cid, rel: 'at' }); }
          if (p.lab_name)    { const lid = `lab:${p.lab_name}`;       add({ id: lid, ring: 'labs',    label: p.lab_name,    radius: 12, route: `/crm?q=${encodeURIComponent(p.lab_name)}` });    ls.push({ source: id, target: lid, rel: 'lab' }); }
          if (p.doctor_name) { const did = `dr:${p.doctor_name}`;     add({ id: did, ring: 'doctors', label: p.doctor_name, radius: 12, route: `/crm?q=${encodeURIComponent(p.doctor_name)}` }); ls.push({ source: id, target: did, rel: 'doctor' }); }
        }
      });

      ((jobs.data ?? []) as Array<{ id: string; display_id: string|null; job_type: string|null; current_stage: string|null; status: string|null; patient_id: string|null }>).forEach((j) => {
        const id = `job:${j.id}`;
        add({ id, ring: 'production', label: j.display_id || j.job_type || 'Job', sub: j.current_stage || j.status || undefined, radius: 11, route: `/production?focus=${j.id}`, preview: { type: 'production_job', id: j.id } });
        ls.push({ source: parentOf(j.patient_id), target: id });
      });

      ((invoices.data ?? []) as Array<{ id: string; invoice_number: string|null; status: string|null; balance_due: number|null; patient_id: string|null }>).forEach((iv) => {
        const id = `inv:${iv.id}`;
        const bal = Number(iv.balance_due ?? 0);
        add({ id, ring: 'billing', label: iv.invoice_number || 'Invoice', sub: bal > 0 ? `Bal $${bal.toFixed(0)}` : (iv.status ?? undefined), radius: 11, route: `/billing/${iv.id}`, preview: { type: 'invoice', id: iv.id } });
        ls.push({ source: parentOf(iv.patient_id), target: id });
      });

      ((inv.data ?? []) as Array<{ id: string; name: string|null; sku: string|null; quantity_on_hand: number|null }>).forEach((it) => {
        const id = `inv-item:${it.id}`;
        add({ id, ring: 'inventory', label: it.name || it.sku || 'Item', sub: `${it.quantity_on_hand ?? 0} on hand`, radius: 10, route: '/inventory' });
        ls.push({ source: 'workspace', target: id });
      });

      ((inbox.data ?? []) as Array<Record<string, unknown>>).forEach((row, i) => {
        const id = `inbox:${(row.id as string) ?? i}`;
        add({ id, ring: 'inbox', label: (row.title as string) || (row.subject as string) || (row.kind as string) || 'Inbox', sub: (row.entity_kind as string) || undefined, radius: 10, route: '/inbox' });
        ls.push({ source: 'workspace', target: id });
      });

      // Seed random positions so the simulation doesn't start collapsed.
      ns.forEach((n) => {
        if (n.fx == null) {
          n.x = W / 2 + (Math.random() - 0.5) * 400;
          n.y = H / 2 + (Math.random() - 0.5) * 300;
        }
      });

      setNodes(ns);
      // d3-force throws "node not found: <id>" if a link references a missing
      // node — drop any dangling edge before handing links to the simulation.
      setLinks(ls.filter((l) => seen.has(String(l.source)) && seen.has(String(l.target))));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [seeCrm, seeProduction, seeBilling, seeInventory]);

  // ---- Simulation --------------------------------------------------------
  useEffect(() => {
    if (!nodes.length) return;
    const sim = forceSimulation<GNode, GLink>(nodes)
      .force('link', forceLink<GNode, GLink>(links).id((d) => (d as GNode).id).distance(90).strength(0.4))
      .force('charge', forceManyBody().strength(-220))
      .force('center', forceCenter(W / 2, H / 2).strength(0.04))
      .force('collide', forceCollide<GNode>().radius((d) => d.radius + 6))
      .alpha(1)
      .alphaDecay(0.035)
      .on('tick', () => forceTick((t) => (t + 1) % 1_000_000));
    simRef.current = sim;
    return () => { sim.stop(); simRef.current = null; };
  }, [nodes, links]);

  // ---- Pan / zoom --------------------------------------------------------
  const vbW = W / view.k, vbH = H / view.k;
  const vbX = view.x - vbW / 2, vbY = view.y - vbH / 2;

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setView((v) => ({ ...v, k: Math.min(4, Math.max(0.3, v.k * factor)) }));
  };

  // Convert client coords → svg viewport coords.
  const clientToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current; if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: vbX + ((clientX - rect.left) / rect.width) * vbW,
      y: vbY + ((clientY - rect.top) / rect.height) * vbH,
    };
  };

  const onSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-node]')) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    panRef.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
  };
  const onSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current) {
      const { x, y } = clientToSvg(e.clientX, e.clientY);
      const n = nodes.find((nn) => nn.id === dragRef.current!.id);
      if (n) { n.fx = x; n.fy = y; simRef.current?.alphaTarget(0.3).restart(); }
      return;
    }
    if (!panRef.current) return;
    const dx = (e.clientX - panRef.current.x) / view.k;
    const dy = (e.clientY - panRef.current.y) / view.k;
    setView((v) => ({ ...v, x: panRef.current!.vx - dx, y: panRef.current!.vy - dy }));
  };
  const onSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current) {
      const n = nodes.find((nn) => nn.id === dragRef.current!.id);
      if (n && !n.pinned) { n.fx = null; n.fy = null; }
      simRef.current?.alphaTarget(0);
      dragRef.current = null;
    }
    panRef.current = null;
    try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

  const onNodePointerDown = (e: React.PointerEvent, n: GNode) => {
    e.stopPropagation();
    dragRef.current = { id: n.id, px: e.clientX, py: e.clientY };
    simRef.current?.alphaTarget(0.3).restart();
  };
  const onNodeDoubleClick = (n: GNode) => {
    n.pinned = !n.pinned;
    if (!n.pinned) { n.fx = null; n.fy = null; }
    forceTick((t) => t + 1);
  };
  const onNodeClick = (e: React.MouseEvent, n: GNode) => {
    if (n.ring === 'workspace') return;
    if (e.shiftKey || e.metaKey || e.ctrlKey || !n.preview) { if (n.route) navigate(n.route); return; }
    openPreview(n.preview.type, n.preview.id);
  };

  // ---- Search filter -----------------------------------------------------
  const q = search.trim().toLowerCase();
  const matched = useMemo(() => new Set(q ? nodes.filter((n) => n.label.toLowerCase().includes(q) || (n.sub?.toLowerCase().includes(q) ?? false) || n.ring.includes(q)).map((n) => n.id) : []), [q, nodes]);

  return (
    <div className="rounded-lg border bg-card/40 overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 p-2 border-b bg-background/70 sticky top-0 z-10">
        <div className="relative flex-1 max-w-sm min-w-[200px]">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search across everything…" className="h-8 pl-7 pr-7 text-xs" />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {q && <span className="text-xs text-muted-foreground">{matched.size} match{matched.size === 1 ? '' : 'es'}</span>}
        <Button variant="outline" size="sm" className="h-8 ml-auto gap-1.5" onClick={() => setShowLabels((v) => !v)}>
          {showLabels ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          <span className="text-xs">{showLabels ? 'Hide names' : 'Show names'}</span>
        </Button>
        <div className="inline-flex items-center rounded-md border h-8">
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setView((v) => ({ ...v, k: Math.max(0.3, v.k / 1.15) }))} aria-label="Zoom out"><ZoomOut className="h-3.5 w-3.5" /></Button>
          <span className="text-[10px] text-muted-foreground px-1 w-10 text-center tabular-nums">{Math.round(view.k * 100)}%</span>
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setView((v) => ({ ...v, k: Math.min(4, v.k * 1.15) }))} aria-label="Zoom in"><ZoomIn className="h-3.5 w-3.5" /></Button>
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setView({ x: W / 2, y: H / 2, k: 1 })} aria-label="Reset"><Maximize2 className="h-3.5 w-3.5" /></Button>
        </div>
      </div>

      {loading ? (
        <div className="p-8"><Skeleton className="h-[60vh] w-full" /></div>
      ) : (
        <svg
          ref={svgRef}
          viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
          onWheel={onWheel}
          onPointerDown={onSvgPointerDown}
          onPointerMove={onSvgPointerMove}
          onPointerUp={onSvgPointerUp}
          onPointerCancel={onSvgPointerUp}
          style={{ cursor: dragRef.current ? 'grabbing' : panRef.current ? 'grabbing' : 'grab', touchAction: 'none' }}
          className="w-full h-auto max-h-[78vh] select-none"
        >
          <rect x={vbX} y={vbY} width={vbW} height={vbH} fill="transparent" />

          {/* Edges */}
          {links.map((l, i) => {
            const s = l.source as GNode; const t = l.target as GNode;
            if (!s || !t || typeof s.x !== 'number' || typeof t.x !== 'number') return null;
            const hi = hover && (s.id === hover || t.id === hover);
            return (
              <line key={i} x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                    stroke={hi ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                    strokeOpacity={hi ? 0.7 : 0.18} strokeWidth={hi ? 1.4 : 0.6} />
            );
          })}

          {/* Nodes */}
          {nodes.map((n) => {
            if (typeof n.x !== 'number' || typeof n.y !== 'number') return null;
            const meta = RING_META[n.ring];
            const Icon = meta.icon;
            const isHover = hover === n.id;
            const highlight = q && matched.has(n.id);
            const dim = (hover && !isHover && !(links.some((l) => (l.source as GNode).id === hover && (l.target as GNode).id === n.id || (l.target as GNode).id === hover && (l.source as GNode).id === n.id))) || (q && !matched.has(n.id));
            const r = n.ring === 'workspace' ? 30 : (isHover || highlight) ? n.radius + 4 : n.radius;
            return (
              <g key={n.id} data-node
                 transform={`translate(${n.x}, ${n.y})`}
                 className={cn('cursor-pointer transition-opacity', dim && 'opacity-25')}
                 onPointerEnter={() => setHover(n.id)}
                 onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
                 onPointerDown={(e) => onNodePointerDown(e, n)}
                 onClick={(e) => onNodeClick(e, n)}
                 onDoubleClick={() => onNodeDoubleClick(n)}>
                <circle r={r}
                        fill={n.ring === 'workspace' ? meta.color : 'hsl(var(--card))'}
                        stroke={highlight ? 'hsl(var(--primary))' : meta.color}
                        strokeWidth={n.pinned ? 3 : (isHover || highlight) ? 2.5 : 1.5}
                        strokeDasharray={n.pinned ? '3 2' : undefined} />
                <foreignObject x={-9} y={-9} width={18} height={18} style={{ pointerEvents: 'none' }}>
                  <Icon className="h-4 w-4" style={{ color: n.ring === 'workspace' ? 'hsl(var(--primary-foreground))' : meta.color }} />
                </foreignObject>
                {(showLabels || isHover || highlight || n.ring === 'workspace') && (
                  <>
                    <text textAnchor="middle" y={r + 11} className="text-[9.5px] font-medium" style={{ fill: 'hsl(var(--foreground))', pointerEvents: 'none' }}>
                      {n.label.length > 18 ? n.label.slice(0, 17) + '…' : n.label}
                    </text>
                    {n.sub && (
                      <text textAnchor="middle" y={r + 22} className="text-[8px]" style={{ fill: 'hsl(var(--muted-foreground))', pointerEvents: 'none' }}>
                        {n.sub.length > 22 ? n.sub.slice(0, 21) + '…' : n.sub}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}
        </svg>
      )}

      <div className="flex flex-wrap gap-3 p-3 border-t bg-background/60 text-xs">
        {(Object.keys(RING_META) as Ring[]).filter((r) => r !== 'workspace').map((r) => {
          const m = RING_META[r];
          const count = nodes.filter((n) => n.ring === r).length;
          return (
            <button key={r} onClick={() => navigate(m.route)} className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />
              <span className="font-medium">{m.label}</span>
              <span className="text-muted-foreground">· {count}</span>
            </button>
          );
        })}
        <div className="ml-auto text-muted-foreground">Drag a node to move · Double-click to pin · Shift-click to open · Drag empty space to pan</div>
      </div>
    </div>
  );
}