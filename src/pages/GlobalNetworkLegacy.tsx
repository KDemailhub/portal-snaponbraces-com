/**
 * GlobalNetwork — workspace-wide relational map. Center = "Workspace",
 * rings = entity types (Projects · Clinics · Labs · Doctors · Production ·
 * Billing · Inventory · Inbox). Each ring shows up to N nodes sampled by
 * recency. Clicking a ring label routes to that module; clicking a node
 * routes to its detail page. Search filters nodes live; toolbar can
 * show/hide labels. All queries RBAC-gated via usePermissions and filtered
 * server-side by RLS.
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
  Search, X, Eye, EyeOff, Network as NetworkIcon, Building2, Stethoscope,
  UserCircle2, Factory, Receipt, Package, Inbox as InboxIcon, FolderKanban,
  ZoomIn, ZoomOut, Maximize2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type RingKey = 'projects' | 'clinics' | 'labs' | 'doctors' | 'production' | 'billing' | 'inventory' | 'inbox';

interface Node {
  key: string;
  ring: RingKey;
  label: string;
  sub?: string;
  route: string;
  preview?: { type: EntityType; id: string };
}

interface RingDef {
  key: RingKey;
  label: string;
  color: string;
  icon: LucideIcon;
  route: string;
  radius: number;
}

const RINGS: RingDef[] = [
  { key: 'projects',   label: 'Projects',   color: 'hsl(var(--primary))',                  icon: FolderKanban,  route: '/',           radius: 130 },
  { key: 'clinics',    label: 'Clinics',    color: 'hsl(var(--chart-1, 220 70% 50%))',     icon: Building2,     route: '/crm',        radius: 175 },
  { key: 'labs',       label: 'Labs',       color: 'hsl(var(--chart-1, 200 70% 45%))',     icon: Building2,     route: '/crm',        radius: 215 },
  { key: 'doctors',    label: 'Doctors',    color: 'hsl(var(--chart-2, 280 60% 55%))',     icon: Stethoscope,   route: '/crm',        radius: 250 },
  { key: 'production', label: 'Production', color: 'hsl(var(--chart-4, 30 80% 55%))',      icon: Factory,       route: '/production', radius: 280 },
  { key: 'billing',    label: 'Billing',    color: 'hsl(var(--chart-5, 0 70% 55%))',       icon: Receipt,       route: '/billing',    radius: 305 },
  { key: 'inventory',  label: 'Inventory',  color: 'hsl(var(--chart-3, 160 60% 45%))',     icon: Package,       route: '/inventory',  radius: 330 },
  { key: 'inbox',      label: 'Inbox',      color: 'hsl(var(--muted-foreground))',         icon: InboxIcon,     route: '/inbox',      radius: 360 },
];

const LIMIT_PER_RING = 10;

export default function GlobalNetwork() {
  const navigate = useNavigate();
  const { can } = usePermissions();
  const { openPreview } = useRelationalNav();
  const [nodes, setNodes] = useState<Node[]>([]);
  const [loading, setLoading] = useState(true);
  const [hovered, setHovered] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showLabels, setShowLabels] = useState(true);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const dragRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  // Permission gates (RLS still authoritative server-side)
  const seeCrm        = can('crm', 'view');
  const seeProduction = can('production', 'view') || can('design', 'view') || can('dispatch', 'view');
  const seeBilling    = can('invoicing', 'view') || can('finance', 'view');
  const seeInventory  = can('inventory', 'view');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      const empty = Promise.resolve({ data: [] as any[] });
      const [projects, clinicAgg, labAgg, doctors, jobs, invoices, inv, inbox] = await Promise.all([
        supabase.from('patients')
          .select('id, patient_name, clinic_name, updated_at')
          .is('archived_at', null).order('updated_at', { ascending: false }).limit(LIMIT_PER_RING),
        seeCrm ? supabase.from('patients')
          .select('clinic_name').not('clinic_name', 'is', null).is('archived_at', null).limit(200) : empty,
        seeCrm ? supabase.from('patients')
          .select('lab_name').not('lab_name', 'is', null).is('archived_at', null).limit(200) : empty,
        seeCrm ? supabase.from('patients')
          .select('doctor_name').not('doctor_name', 'is', null).is('archived_at', null).limit(200) : empty,
        seeProduction ? supabase.from('production_jobs')
          .select('id, display_id, job_type, current_stage, status, patient_id')
          .eq('is_deleted', false).order('updated_at', { ascending: false }).limit(LIMIT_PER_RING) : empty,
        seeBilling ? supabase.from('invoices')
          .select('id, invoice_number, status, balance_due, amount_usd')
          .eq('is_deleted', false).or(EXCLUDE_ESTIMATES).order('updated_at', { ascending: false }).limit(LIMIT_PER_RING) : empty,
        seeInventory ? supabase.from('inventory_items')
          .select('id, name, category, current_stock').eq('is_deleted', false).order('created_at', { ascending: false }).limit(LIMIT_PER_RING) : empty,
        supabase.rpc('get_my_inbox' as never, { _limit: LIMIT_PER_RING } as never).then(
          (r: any) => ({ data: Array.isArray(r?.data) ? r.data : [] }),
          () => ({ data: [] as any[] })
        ),
      ]);
      if (cancelled) return;

      const out: Node[] = [];
      (projects.data ?? []).forEach((p: any) => out.push({
        key: `proj:${p.id}`, ring: 'projects', label: p.patient_name, sub: p.clinic_name ?? undefined,
        route: `/patient/${p.id}`, preview: { type: 'patient', id: p.id },
      }));
      const uniq = (rows: any[], field: string) => Array.from(new Set(rows.map(r => r[field]).filter(Boolean))).slice(0, LIMIT_PER_RING) as string[];
      uniq(clinicAgg.data ?? [], 'clinic_name').forEach(name => out.push({
        key: `clinic:${name}`, ring: 'clinics', label: name, route: `/crm?q=${encodeURIComponent(name)}`,
      }));
      uniq(labAgg.data ?? [], 'lab_name').forEach(name => out.push({
        key: `lab:${name}`, ring: 'labs', label: name, route: `/crm?q=${encodeURIComponent(name)}`,
      }));
      uniq(doctors.data ?? [], 'doctor_name').forEach(name => out.push({
        key: `dr:${name}`, ring: 'doctors', label: name, route: `/crm?q=${encodeURIComponent(name)}`,
      }));
      (jobs.data ?? []).forEach((j: any) => out.push({
        key: `job:${j.id}`, ring: 'production',
        label: j.display_id || j.job_type || 'Job', sub: j.current_stage || j.status || undefined,
        route: `/production/job/${j.id}`, preview: { type: 'production_job', id: j.id },
      }));
      (invoices.data ?? []).forEach((iv: any) => {
        const bal = Number(iv.balance_due ?? 0);
        out.push({
          key: `inv:${iv.id}`, ring: 'billing',
          label: iv.invoice_number || 'Invoice',
          sub: bal > 0 ? `Bal $${bal.toFixed(0)}` : iv.status,
          route: `/billing/${iv.id}`, preview: { type: 'invoice', id: iv.id },
        });
      });
      (inv.data ?? []).forEach((it: any) => out.push({
        key: `inv-item:${it.id}`, ring: 'inventory',
        label: it.name || it.category || 'Item',
        sub: `${it.current_stock ?? 0} in stock`,
        route: `/inventory`,
      }));
      (inbox.data ?? []).forEach((row: any, i: number) => out.push({
        key: `inbox:${row.id ?? i}`, ring: 'inbox',
        label: row.title || row.subject || row.kind || 'Inbox item',
        sub: row.entity_kind || undefined,
        route: '/inbox',
      }));

      setNodes(out);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [seeCrm, seeProduction, seeBilling, seeInventory]);

  const layout = useMemo(() => {
    const W = 1100, H = 760, cx = W / 2, cy = H / 2;
    const positions = new Map<string, { x: number; y: number }>();
    RINGS.forEach((ring) => {
      const ns = nodes.filter(n => n.ring === ring.key);
      const total = Math.max(ns.length, 1);
      ns.forEach((node, i) => {
        const angle = -Math.PI / 2 + (i / total) * Math.PI * 2;
        positions.set(node.key, { x: cx + Math.cos(angle) * ring.radius, y: cy + Math.sin(angle) * ring.radius });
      });
    });
    return { positions, W, H, cx, cy };
  }, [nodes]);

  const q = search.trim().toLowerCase();
  const matches = (n: Node) => !q || n.label.toLowerCase().includes(q) || (n.sub?.toLowerCase().includes(q) ?? false) || n.ring.includes(q);
  const matchedKeys = useMemo(() => new Set(q ? nodes.filter(matches).map(n => n.key) : []), [q, nodes]);

  const downloadSvg = () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'workspace-network.svg'; a.click();
    URL.revokeObjectURL(url);
  };

  // Pan & zoom: maintain a viewBox that is W/k wide centred at (x,y).
  const vbW = layout.W / view.k;
  const vbH = layout.H / view.k;
  const vbX = view.x - vbW / 2;
  const vbY = view.y - vbH / 2;

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setView(v => ({ ...v, k: Math.min(4, Math.max(0.4, v.k * factor)) }));
  };
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-node]') || (e.target as Element).closest('[data-ring-label]')) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    const dx = (e.clientX - dragRef.current.x) / view.k;
    const dy = (e.clientY - dragRef.current.y) / view.k;
    setView(v => ({ ...v, x: dragRef.current!.vx - dx, y: dragRef.current!.vy - dy }));
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current = null;
    try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch {}
  };
  const resetView = () => setView({ x: 0, y: 0, k: 1 });

  const activate = (node: Node, e: React.MouseEvent) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey || !node.preview) { navigate(node.route); return; }
    openPreview(node.preview.type, node.preview.id);
  };

  return (
    <div className="mx-auto max-w-[1200px] p-4 md:p-6 space-y-4">
      <header className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
            <NetworkIcon className="h-3.5 w-3.5" /> Workspace Network
          </div>
          <h1 className="text-2xl font-semibold">Everything, connected</h1>
          <p className="text-sm text-muted-foreground">
            One map of your projects, people, production and money. Click any node to jump straight to it.
          </p>
        </div>
      </header>

      <div className="rounded-lg border bg-card/40 overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 p-2 border-b bg-background/70 sticky top-0 z-10">
          <div className="relative flex-1 max-w-sm min-w-[200px]">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search across everything…"
              className="h-8 pl-7 pr-7 text-xs"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {q && <span className="text-xs text-muted-foreground">{matchedKeys.size} match{matchedKeys.size === 1 ? '' : 'es'}</span>}
          <Button variant="outline" size="sm" className="h-8 ml-auto gap-1.5" onClick={() => setShowLabels(v => !v)}>
            {showLabels ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span className="text-xs">{showLabels ? 'Hide names' : 'Show names'}</span>
          </Button>
          <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={downloadSvg}>
            <span className="text-xs">Export SVG</span>
          </Button>
          <div className="inline-flex items-center rounded-md border h-8">
            <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setView(v => ({ ...v, k: Math.max(0.4, v.k / 1.15) }))} aria-label="Zoom out"><ZoomOut className="h-3.5 w-3.5" /></Button>
            <span className="text-[10px] text-muted-foreground px-1 w-10 text-center tabular-nums">{Math.round(view.k * 100)}%</span>
            <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setView(v => ({ ...v, k: Math.min(4, v.k * 1.15) }))} aria-label="Zoom in"><ZoomIn className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="sm" className="h-8 px-2" onClick={resetView} aria-label="Reset"><Maximize2 className="h-3.5 w-3.5" /></Button>
          </div>
        </div>

        {loading ? (
          <div className="p-8"><Skeleton className="h-[60vh] w-full" /></div>
        ) : (
          <svg ref={svgRef}
               viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
               onWheel={onWheel}
               onPointerDown={onPointerDown}
               onPointerMove={onPointerMove}
               onPointerUp={onPointerUp}
               onPointerCancel={onPointerUp}
               style={{ cursor: dragRef.current ? 'grabbing' : 'grab', touchAction: 'none' }}
               className="w-full h-auto max-h-[78vh] select-none">
            {/* Invisible background rect so pan can start anywhere */}
            <rect x={vbX} y={vbY} width={vbW} height={vbH} fill="transparent" />
            {/* Ring guides + clickable labels */}
            {RINGS.map((ring) => (
              <g key={ring.key}>
                <circle cx={layout.cx} cy={layout.cy} r={ring.radius} fill="none" stroke="hsl(var(--border))" strokeDasharray="2 4" strokeWidth={0.5} opacity={0.6} />
                <g data-ring-label transform={`translate(${layout.cx + ring.radius - 4}, ${layout.cy - 6})`}
                   className="cursor-pointer" onClick={() => navigate(ring.route)}>
                  <rect x={-2} y={-10} width={ring.label.length * 6 + 8} height={16} rx={3} fill="hsl(var(--background))" stroke={ring.color} strokeOpacity={0.5} />
                  <text x={4} y={1} className="text-[10px] font-medium" style={{ fill: ring.color }}>{ring.label}</text>
                </g>
              </g>
            ))}

            {/* Edges from center to each node */}
            {nodes.map((n) => {
              const pos = layout.positions.get(n.key); if (!pos) return null;
              const highlighted = hovered === n.key || (q && matchedKeys.has(n.key));
              return (
                <line key={`e-${n.key}`} x1={layout.cx} y1={layout.cy} x2={pos.x} y2={pos.y}
                  stroke={highlighted ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                  strokeOpacity={highlighted ? 0.7 : 0.15} strokeWidth={highlighted ? 1.2 : 0.5} />
              );
            })}

            {/* Center */}
            <g transform={`translate(${layout.cx}, ${layout.cy})`}>
              <circle r={48} fill="hsl(var(--primary))" stroke="hsl(var(--primary))" strokeOpacity={0.25} strokeWidth={10} />
              <text textAnchor="middle" dy={2} className="fill-primary-foreground text-[12px] font-semibold" style={{ pointerEvents: 'none' }}>Workspace</text>
              <text textAnchor="middle" dy={18} className="fill-primary-foreground/70 text-[8.5px] uppercase tracking-wider" style={{ pointerEvents: 'none' }}>{nodes.length} nodes</text>
            </g>

            {/* Nodes */}
            {nodes.map((node) => {
              const pos = layout.positions.get(node.key); if (!pos) return null;
              const ring = RINGS.find(r => r.key === node.ring)!;
              const Icon = ring.icon;
              const isHover = hovered === node.key;
              const highlight = q && matchedKeys.has(node.key);
              const dim = (hovered && !isHover) || (q && !matchedKeys.has(node.key));
              return (
                <g key={node.key} data-node
                   transform={`translate(${pos.x}, ${pos.y})`}
                   className={cn('cursor-pointer transition-opacity', dim && 'opacity-25')}
                   onPointerEnter={() => setHovered(node.key)}
                   onPointerLeave={() => setHovered(null)}
                   onClick={(e) => activate(node, e)}>
                  <circle r={isHover || highlight ? 19 : 15} fill="hsl(var(--card))"
                    stroke={highlight ? 'hsl(var(--primary))' : ring.color}
                    strokeWidth={isHover || highlight ? 2.5 : 1.5} />
                  <foreignObject x={-8} y={-8} width={16} height={16} style={{ pointerEvents: 'none' }}>
                    <Icon className="h-3.5 w-3.5" style={{ color: ring.color }} />
                  </foreignObject>
                  {(showLabels || isHover || highlight) && (
                    <>
                      <text textAnchor="middle" y={30} className="fill-foreground text-[9px] font-medium" style={{ pointerEvents: 'none' }}>
                        {node.label.length > 18 ? node.label.slice(0, 17) + '…' : node.label}
                      </text>
                      {node.sub && (
                        <text textAnchor="middle" y={40} className="fill-muted-foreground text-[7.5px]" style={{ pointerEvents: 'none' }}>
                          {node.sub.length > 22 ? node.sub.slice(0, 21) + '…' : node.sub}
                        </text>
                      )}
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        )}

        {/* Legend */}
        <div className="flex flex-wrap gap-3 p-3 border-t bg-background/60 text-xs">
          {RINGS.map((ring) => {
            const count = nodes.filter(n => n.ring === ring.key).length;
            return (
              <button key={ring.key} onClick={() => navigate(ring.route)}
                      className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: ring.color }} />
                <span className="font-medium">{ring.label}</span>
                <span className="text-muted-foreground">· {count}</span>
              </button>
            );
          })}
          <div className="ml-auto text-muted-foreground">Filtered by your role &amp; RLS · Click = preview · Shift-click = open · Drag to pan · Wheel to zoom</div>
        </div>
      </div>
    </div>
  );
}