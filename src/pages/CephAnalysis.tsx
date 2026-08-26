/**
 * CephAnalysis — the analysis workspace: tracing, parameters, VTO, growth,
 * target solver, scenarios, facial photograph and report publishing.
 *
 * Access: reading/writing this row is governed entirely by the RLS policy on
 * `ceph_analyses`, which delegates to can_access_patient. This page performs no
 * access check of its own — an unauthorised analysis simply returns no row.
 *
 * All state is server-side. Landmarks, calibration and measurements have their
 * own columns; the rest of the workspace document (clinic norms, view layers,
 * VTO regions and ratios, growth settings, photograph fit) lives in `tracing`,
 * so the workspace resumes on any device with no file juggling.
 *
 * One forward model: growth → treatment movement → measurement, via
 * `forward()`. A VTO number and a diagnostic number never come from two paths.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ArrowLeft, Cloud, CloudOff, Loader2, Minimize2, Ruler } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import CephImagePicker from '@/components/ceph/CephImagePicker';
import CephTracingCanvas, { type CanvasMode, type CanvasOverlay } from '@/components/ceph/CephTracingCanvas';
import CephLandmarkPanel from '@/components/ceph/CephLandmarkPanel';
import CephMeasurements from '@/components/ceph/CephMeasurements';
import CephViewControls from '@/components/ceph/CephViewControls';
import CephVtoPanel from '@/components/ceph/CephVtoPanel';
import CephGrowthPanel from '@/components/ceph/CephGrowthPanel';
import CephSolverPanel from '@/components/ceph/CephSolverPanel';
import CephScenarios, { scenarioSummary } from '@/components/ceph/CephScenarios';
import CephPhotoPanel from '@/components/ceph/CephPhotoPanel';
import {
  PH_NORMS, PH_OWN_BY, emptyPhoto, initialFit, normalisePhoto, phCompute, toCeph, type PhotoState,
} from '@/lib/ceph/photo';
import { useCephPhoto } from '@/hooks/useCephPhoto';
import CephReportPanel from '@/components/ceph/CephReportPanel';
import CephAdminUnlock, { useCephUnlock } from '@/components/ceph/CephAdminUnlock';
import CephStageRail, { type Stage } from '@/components/ceph/CephStageRail';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { useCephAutosave } from '@/hooks/useCephAutosave';
import { ALL_LAYERS_ON, LANDMARKS, type Points, type Pt, type TraceLayer } from '@/lib/ceph/landmarks';
import { facing } from '@/lib/ceph/geometry';
import { calibrationFrom, computeAll } from '@/lib/ceph/measure';
import { NORM_SECTIONS, resolveRow, type CustomNorms } from '@/lib/ceph/norms';
import {
  emptyVto, makeRegion, regionMoved, movementSummary, vtoGuardrails,
  type RegionRole, type VtoState,
} from '@/lib/ceph/vto';
import { emptyGrowth, growthActive, growthSummary, type GrowthState } from '@/lib/ceph/growth';
import { forward, growthOnly } from '@/lib/ceph/forward';
import type { MoveField } from '@/lib/ceph/solve';
import type { ReportInput } from '@/lib/ceph/report';

interface Analysis {
  id: string;
  patient_id: string;
  plan_id: string | null;
  image_asset_id: string | null;
  title: string | null;
  norm_pack: string | null;
  status: string;
  published_at: string | null;
  updated_at: string;
  landmarks: unknown;
  calibration: unknown;
  tracing: unknown;
}

const asPoints = (v: unknown): Points => {
  if (!v || typeof v !== 'object') return {};
  const out: Points = {};
  for (const [k, p] of Object.entries(v as Record<string, unknown>)) {
    const q = p as { x?: unknown; y?: unknown };
    if (typeof q?.x === 'number' && typeof q?.y === 'number') out[k] = { x: q.x, y: q.y };
  }
  return out;
};

/** The workspace document stored in `tracing`. Unknown keys are preserved. */
interface TracingDoc {
  customNorms?: CustomNorms;
  vto?: VtoState;
  growth?: GrowthState;
  photo?: PhotoState;
  layers?: Record<TraceLayer, boolean>;
  showTracing?: boolean;
  showLabels?: boolean;
}

export default function CephAnalysis() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const navigate = useNavigate();
  const [row, setRow] = useState<Analysis | null>(null);
  const [patientName, setPatientName] = useState<string>('');
  const [demographics, setDemographics] = useState<{ label: string; value: string }[]>([]);
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [savingTitle, setSavingTitle] = useState(false);

  const [points, setPoints] = useState<Points>({});
  const [knownMm, setKnownMm] = useState<number | null>(null);
  const [normPack, setNormPack] = useState('default');
  const [customNorms, setCustomNorms] = useState<CustomNorms>({});
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [layers, setLayers] = useState<Record<TraceLayer, boolean>>(ALL_LAYERS_ON);
  const [showTracing, setShowTracing] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  /* calibration tables (soft-tissue ratios, growth increments) are locked until Alt+Shift+I */
  const unlock = useCephUnlock();

  /* VTO / growth / photograph */
  const [vto, setVto] = useState<VtoState>(() => emptyVto());
  const [growth, setGrowth] = useState<GrowthState>(() => emptyGrowth());
  const [photo, setPhoto] = useState<PhotoState>(() => emptyPhoto());
  const [drawing, setDrawing] = useState<'region' | 'soft' | null>(null);
  /* photograph interaction lives here so the film surface can service it */
  const [photoPlot, setPhotoPlot] = useState<string | null>(null);
  const [photoDragging, setPhotoDragging] = useState(false);
  const [filmSize, setFilmSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [drawRole, setDrawRole] = useState<RegionRole>('maxilla');
  const [draft, setDraft] = useState<Pt[]>([]);
  const [selectedUid, setSelectedUid] = useState<number | null>(null);
  const [tab, setTab] = useState('tracing');
  const [compareId, setCompareId] = useState<string | null>(null);
  const [compareVto, setCompareVto] = useState<{ vto: VtoState; growth: GrowthState } | null>(null);
  const [presentation, setPresentation] = useState(false);

  const undoStack = useRef<Points[]>([]);
  const redoStack = useRef<Points[]>([]);
  const [historyTick, setHistoryTick] = useState(0);
  const hydrated = useRef(false);

  const imageUrl = useAssetUrl(imagePath, 900);
  const { status: saveStatus, savedAt, queue } = useCephAutosave(analysisId);

  const mmPerPx = useMemo(() => calibrationFrom(points, knownMm), [points, knownMm]);
  const measurements = useMemo(() => computeAll(points, mmPerPx), [points, mmPerPx]);
  const fma = typeof measurements.FMA === 'number' ? measurements.FMA : null;

  const fwdInput = useMemo(
    () => ({ pts: points, mmPerPx, vto, growth, fma }),
    [points, mmPerPx, vto, growth, fma],
  );
  const sim = useMemo(() => forward(fwdInput), [fwdInput]);
  const grown = useMemo(() => growthOnly(fwdInput), [fwdInput]);
  const compareSim = useMemo(() => {
    if (!compareVto?.vto) return null;
    return forward({ pts: points, mmPerPx, vto: compareVto.vto, growth: compareVto.growth || growth, fma });
  }, [compareVto, points, mmPerPx, growth, fma]);

  const planActive = vto.regions.some(regionMoved) || growthActive(growth, mmPerPx);
  const warnings = useMemo(() => vtoGuardrails(points, vto, sim.outline), [points, vto, sim.outline]);

  const resolveImage = useCallback(async (assetId: string | null) => {
    if (!assetId) { setImagePath(null); return; }
    const { data } = await supabase
      // soft-delete-ok: resolving the already-selected image by id
      .from('assets')
      .select('file_url')
      .eq('id', assetId)
      .maybeSingle();
    setImagePath(data?.file_url ?? null);
  }, []);

  const load = useCallback(async () => {
    if (!analysisId) return;
    setLoading(true); setErr(null);
    const { data, error } = await supabase
      .from('ceph_analyses')
      .select('id, patient_id, plan_id, image_asset_id, title, norm_pack, status, published_at, updated_at, landmarks, calibration, tracing')
      .eq('id', analysisId)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error) { setErr(error.message); setLoading(false); return; }
    if (!data) { setErr('This analysis does not exist, or you do not have access to its project.'); setLoading(false); return; }
    const a = data as unknown as Analysis;
    setRow(a);
    setPoints(asPoints(a.landmarks));
    undoStack.current = []; redoStack.current = [];
    const cal = (a.calibration || {}) as { knownMm?: number | null };
    setKnownMm(typeof cal.knownMm === 'number' ? cal.knownMm : null);
    setNormPack(a.norm_pack || 'default');
    const doc = (a.tracing || {}) as TracingDoc;
    setCustomNorms(doc.customNorms && typeof doc.customNorms === 'object' ? doc.customNorms : {});
    setVto(doc.vto?.regions ? { ...emptyVto(), ...doc.vto } : emptyVto());
    setGrowth(doc.growth?.inc ? { ...emptyGrowth(), ...doc.growth } : emptyGrowth());
    setPhoto(normalisePhoto(doc.photo));
    if (doc.layers) setLayers({ ...ALL_LAYERS_ON, ...doc.layers });
    if (typeof doc.showTracing === 'boolean') setShowTracing(doc.showTracing);
    if (typeof doc.showLabels === 'boolean') setShowLabels(doc.showLabels);
    const { data: pat } = await supabase
      // soft-delete-ok: label for the analysis's own project, archived included
      .from('patients')
      .select('patient_name, patient_id_label, patient_age, patient_sex, doctor_name, clinic_name')
      .eq('id', a.patient_id).maybeSingle();
    setPatientName(pat?.patient_name || 'Project');
    setDemographics([
      { label: 'Project', value: pat?.patient_name || '' },
      { label: 'Reference', value: pat?.patient_id_label || '' },
      { label: 'Age', value: pat?.patient_age ? `${pat.patient_age} years` : '' },
      { label: 'Sex', value: pat?.patient_sex || '' },
      { label: 'Doctor', value: pat?.doctor_name || '' },
      { label: 'Clinic', value: pat?.clinic_name || '' },
    ]);
    await resolveImage(a.image_asset_id);
    hydrated.current = true;
    setLoading(false);
  }, [analysisId, resolveImage]);

  useEffect(() => { void load(); }, [load]);

  // The active target is derived: an explicit pick while it is still unplaced,
  // otherwise the first landmark that still needs a point.
  const activeKey = useMemo(() => {
    if (pickedKey && !points[pickedKey]) return pickedKey;
    const next = LANDMARKS.find((l) => !points[l.k] && !l.opt) || LANDMARKS.find((l) => !points[l.k]);
    return next?.k ?? null;
  }, [pickedKey, points]);

  // Autosave whenever any part of the workspace document changes.
  useEffect(() => {
    if (!hydrated.current || !row) return;
    queue({
      landmarks: points,
      calibration: { mmPerPx, knownMm },
      measurements: measurements as Record<string, number | null>,
      norm_pack: normPack,
      tracing: { customNorms, vto, growth, photo, layers, showTracing, showLabels } as Record<string, unknown>,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, knownMm, normPack, mmPerPx, customNorms, vto, growth, photo, layers, showTracing, showLabels]);

  /** Every discrete edit pushes the pre-edit document so undo/redo is exact. */
  const commit = useCallback((next: (prev: Points) => Points) => {
    setPoints((prev) => {
      undoStack.current = [...undoStack.current.slice(-49), prev];
      redoStack.current = [];
      setHistoryTick((t) => t + 1);
      return next(prev);
    });
  }, []);

  const place = useCallback((key: string, x: number, y: number) => {
    commit((p) => ({ ...p, [key]: { x, y } }));
    setSelectedKey(key);
  }, [commit]);

  // Drag streams many updates — snapshot once on the first move of a drag.
  const dragging = useRef<string | null>(null);
  const move = useCallback((key: string, x: number, y: number) => {
    if (dragging.current !== key) {
      dragging.current = key;
      commit((p) => ({ ...p, [key]: { x, y } }));
      window.setTimeout(() => { dragging.current = null; }, 400);
      return;
    }
    setPoints((p) => ({ ...p, [key]: { x, y } }));
  }, [commit]);

  const clearPoint = useCallback((key: string) => {
    commit((p) => { const n = { ...p }; delete n[key]; return n; });
    setPickedKey(key);
  }, [commit]);

  const clearAll = useCallback(() => {
    commit(() => ({}));
    setSelectedKey(null);
    setPickedKey(null);
  }, [commit]);

  const nudge = useCallback((dx: number, dy: number) => {
    const key = selectedKey;
    if (!key) return;
    commit((p) => (p[key] ? { ...p, [key]: { x: p[key].x + dx, y: p[key].y + dy } } : p));
  }, [selectedKey, commit]);

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    setPoints((cur) => { redoStack.current = [...redoStack.current, cur]; return prev; });
    setHistoryTick((t) => t + 1);
  }, []);

  const redo = useCallback(() => {
    const nextDoc = redoStack.current.pop();
    if (!nextDoc) return;
    setPoints((cur) => { undoStack.current = [...undoStack.current, cur]; return nextDoc; });
    setHistoryTick((t) => t + 1);
  }, []);

  const step = useCallback((dir: 1 | -1) => {
    const list = LANDMARKS.map((l) => l.k);
    const anchor = selectedKey ?? activeKey ?? list[0];
    const i = list.indexOf(anchor);
    const target = list[(i + dir + list.length) % list.length];
    setPickedKey(target);
    setSelectedKey(target);
  }, [selectedKey, activeKey]);

  /* ------------------------------------------------------- VTO drawing */

  const startDraw = useCallback((what: 'region' | 'soft' | null, role?: RegionRole) => {
    setDraft([]);
    setDrawing(what);
    if (role) setDrawRole(role);
    if (what) setTab('vto');
  }, []);

  const finishDraft = useCallback(() => {
    if (drawing === 'region') {
      if (draft.length < 3) { toast.error('A segment needs at least three points.'); return; }
      const r = makeRegion(vto.nextUid, drawRole, draft);
      setVto((v) => ({ ...v, regions: [...v.regions, r], nextUid: v.nextUid + 1 }));
      setSelectedUid(vto.nextUid);
    } else if (drawing === 'soft') {
      if (draft.length < 3) { toast.error('A profile needs at least three points.'); return; }
      setVto((v) => ({ ...v, soft: draft.map((p) => ({ x: p.x, y: p.y })) }));
    }
    setDraft([]);
    setDrawing(null);
  }, [drawing, draft, vto.nextUid, drawRole]);

  const cancelDraft = useCallback(() => { setDraft([]); setDrawing(null); }, []);

  const softMove = useCallback((index: number, x: number, y: number) => {
    setVto((v) => ({ ...v, soft: v.soft.map((n, i) => (i === index ? { x, y } : n)) }));
  }, []);

  const applySolved = useCallback((moves: { uid: number; f: MoveField; val: number }[]) => {
    setVto((v) => ({
      ...v,
      regions: v.regions.map((r) => {
        const mine = moves.filter((m) => m.uid === r.uid);
        if (!mine.length) return r;
        const next = { ...r };
        for (const m of mine) next[m.f] = m.val;
        return next;
      }),
    }));
  }, []);

  // Keyboard: stepping, nudging, deletion, history, view toggles, full screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      const d = e.shiftKey ? 10 : 1;
      switch (e.key) {
        case 'ArrowLeft': if (selectedKey) { e.preventDefault(); nudge(-d, 0); } break;
        case 'ArrowRight': if (selectedKey) { e.preventDefault(); nudge(d, 0); } break;
        case 'ArrowUp': if (selectedKey) { e.preventDefault(); nudge(0, -d); } break;
        case 'ArrowDown': if (selectedKey) { e.preventDefault(); nudge(0, d); } break;
        case 'Delete': case 'Backspace':
          if (selectedKey && points[selectedKey]) { e.preventDefault(); clearPoint(selectedKey); }
          break;
        case 'Enter': if (drawing) { e.preventDefault(); finishDraft(); } break;
        case ' ': case 'n': case 'N': e.preventDefault(); step(1); break;
        case 'p': case 'P': e.preventDefault(); step(-1); break;
        case 't': case 'T': setShowTracing((v) => !v); break;
        case 'l': case 'L': setShowLabels((v) => !v); break;
        case 'v': case 'V': setVto((v) => ({ ...v, showSim: !v.showSim })); break;
        case 'f': case 'F': setFullscreen((v) => !v); break;
        case 'Escape':
          if (drawing) { cancelDraft(); break; }
          if (presentation) { setPresentation(false); break; }
          setFullscreen(false);
          break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nudge, selectedKey, points, clearPoint, step, undo, redo, drawing, finishDraft, cancelDraft, presentation]);

  const selectImage = async (assetId: string) => {
    if (!row) return;
    const { error } = await supabase
      .from('ceph_analyses')
      .update({ image_asset_id: assetId } as never)
      .eq('id', row.id);
    if (error) { toast.error(error.message); return; }
    setRow({ ...row, image_asset_id: assetId });
    await resolveImage(assetId);
  };

  const saveTitle = async (title: string) => {
    if (!row || title === (row.title || '')) return;
    setSavingTitle(true);
    const { error } = await supabase
      .from('ceph_analyses')
      .update({ title: title.trim() || 'Cephalometric analysis' } as never)
      .eq('id', row.id);
    setSavingTitle(false);
    if (error) { toast.error(error.message); return; }
    setRow({ ...row, title });
  };

  /* NOTE: every hook must run on every render, so the loading / error early
     returns live BELOW the last hook in this component. */


  const saveLabel =
    saveStatus === 'saving' ? 'Saving…'
      : saveStatus === 'pending' ? 'Unsaved changes'
        : saveStatus === 'offline' ? 'Offline — will save when back'
          : saveStatus === 'error' ? 'Save failed'
            : savedAt ? `Saved ${format(savedAt, 'HH:mm:ss')}` : 'All changes saved automatically';

  const photoResults = useMemo(
    () => phCompute((k) => {
      const l = photo.lm[k];
      return l ? toCeph(photo.fit, l.u, l.v) : points[k] ?? null;
    }, mmPerPx),
    [photo.lm, photo.fit, points, mmPerPx],
  );

  const photoRender = useCephPhoto({ photo, soft: vto.soft, simOutline: sim.outline });

  /* first load of a photograph gets a sensible placement rather than a corner */
  const photoInit = useRef<string | null>(null);
  useEffect(() => {
    if (!photo.assetId || !photoRender.natW || !filmSize.w) return;
    if (photoInit.current === photo.assetId) return;
    photoInit.current = photo.assetId;
    if (photo.fit.tx === 0 && photo.fit.ty === 0 && photo.fit.s === 1 && photo.fit.rot === 0) {
      setPhoto((p) => ({ ...p, fit: initialFit(photoRender.natW, photoRender.natH, filmSize.w, filmSize.h) }));
    }
  }, [photo.assetId, photo.fit, photoRender.natW, photoRender.natH, filmSize]);

  const plotPhoto = useCallback((u: number, v: number) => {
    const armed = photoPlot;
    if (!armed) return;
    const key = armed.slice(armed.indexOf(':') + 1);
    if (armed.startsWith('fit:')) {
      setPhoto((p) => ({ ...p, fitLocal: { ...p.fitLocal, [key]: { u, v } }, accepted: false }));
    } else {
      setPhoto((p) => ({ ...p, lm: { ...p.lm, [key]: { u, v } } }));
    }
    setPhotoPlot(null);
  }, [photoPlot]);

  /* ---- from here on the component is past every hook, so early returns are safe ---- */
  if (loading) {
    return (
      <div className="p-6 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading analysis…
      </div>
    );
  }

  if (err || !row) {
    return (
      <div className="p-6 space-y-3">
        <Button variant="ghost" size="sm" onClick={() => navigate('/ceph')}>
          <ArrowLeft className="w-4 h-4 mr-1" /> Back to Ceph-VTO
        </Button>
        <Card><CardContent className="p-6 text-sm">{err || 'This analysis could not be opened.'}</CardContent></Card>
      </div>
    );
  }


  const canvasMode: CanvasMode = drawing === 'region' ? 'region' : drawing === 'soft' ? 'soft' : 'landmark';

  const overlay: CanvasOverlay = {
    regions: vto.regions,
    soft: vto.soft,
    simOutline: sim.outline,
    growthOutline: grown?.outline ?? null,
    simPoints: planActive ? sim.points : null,
    compareOutline: compareSim?.outline ?? null,
    compareLabel: compareId ? 'scenario' : null,
    mmPerPx,
    facing: facing(points),
    opacity: vto.opacity,
    showSim: vto.showSim && planActive,
    selectedUid,
  };

  const canvas = imageUrl ? (
    <CephTracingCanvas
      imageUrl={imageUrl}
      points={points}
      activeKey={activeKey}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onPlace={place}
      onMove={move}
      onUndo={undo}
      onRedo={redo}
      canUndo={undoStack.current.length > 0}
      canRedo={redoStack.current.length > 0}
      layers={layers}
      showTracing={showTracing}
      showLabels={showLabels}
      mode={canvasMode}
      draft={draft}
      onDraftPoint={(p) => setDraft((d) => [...d, p])}
      onDraftClose={finishDraft}
      onSoftMove={softMove}
      onRegionPick={setSelectedUid}
      overlay={overlay}
      onImageSize={(w, h) => setFilmSize((f) => (f.w === w && f.h === h ? f : { w, h }))}
      photo={photoRender.href && photoRender.natW ? {
        href: photoRender.href,
        natW: photoRender.natW,
        natH: photoRender.natH,
        fit: photo.fit,
        opacity: photo.opacity,
        show: photo.show,
        points: [
          ...Object.entries(photo.lm).map(([key, l]) => ({ key, u: l.u, v: l.v, own: !!PH_OWN_BY[key] })),
          ...Object.entries(photo.fitLocal)
            .filter(([key]) => !photo.lm[key])
            .map(([key, l]) => ({ key, u: l.u, v: l.v, own: false })),
        ],
        plotting: !!photoPlot,
        onPlot: plotPhoto,
        dragging: photoDragging,
        onDrag: (dx, dy) => setPhoto((p) => ({ ...p, fit: { ...p.fit, tx: p.fit.tx + dx, ty: p.fit.ty + dy }, accepted: false })),
      } : null}
    />
  ) : (
    <div className="p-10 text-sm text-muted-foreground">Resolving image…</div>
  );

  const panel = (
    <CephLandmarkPanel
      points={points}
      activeKey={activeKey}
      selectedKey={selectedKey}
      onActivate={(k) => { setPickedKey(k); setSelectedKey(k); }}
      onClear={clearPoint}
      onPrev={() => step(-1)}
      onNext={() => step(1)}
      onClearAll={clearAll}
      knownMm={knownMm}
      onKnownMm={setKnownMm}
      mmPerPx={mmPerPx}
      normPack={normPack}
      onNormPack={setNormPack}
    />
  );

  const viewControls = (
    <CephViewControls
      layers={layers}
      onLayers={setLayers}
      showTracing={showTracing}
      onShowTracing={setShowTracing}
      showLabels={showLabels}
      onShowLabels={setShowLabels}
      fullscreen={fullscreen}
      onFullscreen={setFullscreen}
    />
  );

  const vtoPanel = (
    <CephVtoPanel
      points={points}
      mmPerPx={mmPerPx}
      vto={vto}
      onChange={setVto}
      simOutline={sim.outline}
      calibrationUnlocked={unlock.unlocked}
      drawing={drawing}
      onDraw={startDraw}
      selectedUid={selectedUid}
      onSelectUid={setSelectedUid}
      draftCount={draft.length}
      onFinishDraft={finishDraft}
      onCancelDraft={cancelDraft}
    />
  );

  /* Current vs predicted, for every computed parameter that changed. */
  const diffRows = NORM_SECTIONS.flatMap((s) => s.rows)
    .map((r) => {
      const cur = measurements[r.key];
      const pred = sim.metrics[r.key];
      if (typeof cur !== 'number' || typeof pred !== 'number') return null;
      const d = pred - cur;
      if (Math.abs(d) < 0.05) return null;
      const norm = resolveRow(r, normPack, customNorms);
      return { key: r.key, name: r.name, unit: r.unit, digits: r.digits ?? 1, cur, pred, d, lo: norm.lo, hi: norm.hi };
    })
    .filter(Boolean) as { key: string; name: string; unit: string; digits: number; cur: number; pred: number; d: number; lo: number; hi: number }[];

  const reportInput: ReportInput = {
    title: row.title || 'Cephalometric analysis',
    patientName,
    demographics,
    createdAt: new Date(),
    normPack,
    customNorms,
    measurements,
    predicted: planActive ? sim.metrics : null,
    growthOnly: grown?.metrics ?? null,
    photo: photo.assetId ? {
      fitted: photo.accepted && photo.rms !== null,
      rmsMm: photo.rms !== null && mmPerPx !== null ? photo.rms * mmPerPx : null,
      scale: photo.fit.s,
      rotationDeg: (photo.fit.rot * 180) / Math.PI,
      anchors: Object.keys(photo.fitLocal).length,
      pointsPlotted: Object.keys(photo.lm).length,
      analysis: PH_NORMS.map((n) => {
        const v = photoResults[n.k];
        return {
          name: n.n,
          value: typeof v === 'number' && Number.isFinite(v) ? v : null,
          norm: `${n.lo}–${n.hi}${n.u === '%' ? ' %' : n.u === 'mm' ? ' mm' : '°'}`,
          unit: n.u,
        };
      }),
      morph: {
        on: photo.morph, amount: photo.morphAmt, masked: photo.mask,
        sigma: photo.sigma, depth: photo.depth,
      },
    } : null,
    vto: planActive ? vto : null,
    growth: growthActive(growth, mmPerPx) ? growth : null,
    warnings,
    scenarios: compareVto ? [{ name: 'Compared scenario', summary: scenarioSummary(compareVto.vto) }] : [],
    calibrationMm: knownMm,
    mmPerPx,
  };

  const movementLine = vto.regions.filter(regionMoved).map((r) => `${r.name}: ${movementSummary(r)}`).join(' · ');

  /* Presentation mode: the film, the prediction and the movement summary. */
  if (presentation) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col">
        <div className="border-b px-4 py-2 flex items-center gap-3 text-sm">
          <Ruler className="w-4 h-4 text-primary" />
          <span className="font-medium truncate">{row.title || 'Cephalometric analysis'}</span>
          <span className="text-muted-foreground truncate">· {patientName}</span>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setPresentation(false)}>
            <Minimize2 className="w-3.5 h-3.5 mr-1" /> Exit presentation
          </Button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-4">{canvas}</div>
        <div className="border-t px-4 py-3 text-sm space-y-1">
          <p>{movementLine || 'No treatment movement yet.'}</p>
          {growthActive(growth, mmPerPx) && <p className="text-muted-foreground">{growthSummary(growth, fma)}</p>}
          {!!warnings.length && <p className="text-amber-600 dark:text-amber-400">{warnings[0]}</p>}
        </div>
      </div>
    );
  }

  // Full-screen mode: the tracing workspace only, no app chrome, Esc exits.
  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col" data-history={historyTick}>
        <div className="border-b px-3 py-2 space-y-2">
          <div className="flex items-center gap-2 text-sm">
            <Ruler className="w-4 h-4 text-primary" />
            <span className="font-medium truncate">{row.title || 'Cephalometric analysis'}</span>
            <span className="text-muted-foreground truncate">· {patientName}</span>
            <span className="ml-auto text-xs text-muted-foreground">{saveLabel}</span>
          </div>
          {viewControls}
        </div>
        <div className="flex-1 min-h-0 grid lg:grid-cols-[1fr_340px]">
          <div className="min-h-0 overflow-auto p-3">{canvas}</div>
          <div className="border-l overflow-y-auto p-4">
            <Tabs value={tab === 'vto' ? 'vto' : 'landmarks'} onValueChange={setTab}>
              <TabsList className="w-full">
                <TabsTrigger value="landmarks" className="flex-1">Landmarks</TabsTrigger>
                <TabsTrigger value="vto" className="flex-1">VTO</TabsTrigger>
              </TabsList>
              <TabsContent value="landmarks" className="mt-3">{panel}</TabsContent>
              <TabsContent value="vto" className="mt-3">{vtoPanel}</TabsContent>
            </Tabs>
          </div>
        </div>
      <CephAdminUnlock open={unlock.open} onOpenChange={unlock.setOpen} onUnlocked={() => unlock.setUnlocked(true)} />
      </div>
    );
  }

  /* stage rail — plain derived values, no hooks, so it is safe below the early returns */
  const placedCount = LANDMARKS.filter((l) => !!points[l.k]).length;
  const requiredMissing = LANDMARKS.filter((l) => !l.opt && !points[l.k]).length;
  const stages: Stage[] = [
    {
      key: 'tracing',
      label: 'Tracing',
      hint: `${placedCount} / ${LANDMARKS.length} placed${requiredMissing ? ` · ${requiredMissing} required left` : ''}`,
      done: requiredMissing === 0,
      warn: requiredMissing > 0,
    },
    {
      key: 'measurements',
      label: 'Measurements',
      hint: mmPerPx === null ? 'calibration pending' : `against ${normPack}`,
      done: mmPerPx !== null && requiredMissing === 0,
      warn: mmPerPx === null,
    },
    {
      key: 'vto',
      label: 'VTO',
      hint: vto.regions.length ? `${vto.regions.length} region${vto.regions.length === 1 ? '' : 's'} planned` : 'no movements yet',
      done: vto.regions.length > 0,
    },
    {
      key: 'growth',
      label: 'Growth & targets',
      hint: growthActive(growth, mmPerPx) ? growthSummary(growth, fma) : 'growth not included',
      done: growthActive(growth, mmPerPx),

    },
    {
      key: 'scenarios',
      label: 'Scenarios',
      hint: compareId ? 'comparing a saved scenario' : 'save and compare plans',
    },
    {
      key: 'photo',
      label: 'Photograph',
      hint: photo.assetId ? (photo.accepted ? 'fitted' : 'placed, fit not accepted') : 'no photograph',
      done: !!photo.assetId && photo.accepted,
    },
    {
      key: 'report',
      label: 'Report',
      hint: row.published_at ? `published ${format(new Date(row.published_at), 'dd/MM/yyyy')}` : 'not published',
      done: !!row.published_at,
    },
  ];

  return (
    <div className="p-4 md:p-6 space-y-4" data-history={historyTick}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate('/ceph')}>
            <ArrowLeft className="w-4 h-4 mr-1" /> Ceph-VTO
          </Button>
          <div className="flex items-center gap-2">
            <Ruler className="w-5 h-5 text-primary" />
            <Input
              defaultValue={row.title || ''}
              onBlur={(e) => void saveTitle(e.target.value)}
              className="h-9 text-lg font-semibold max-w-md"
              placeholder="Cephalometric analysis"
            />
            {savingTitle && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
          </div>
          <p className="text-sm text-muted-foreground">
            {patientName} · updated {format(new Date(row.updated_at), 'dd/MM/yyyy HH:mm')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground flex items-center gap-1">
            {saveStatus === 'offline' || saveStatus === 'error'
              ? <CloudOff className="w-3.5 h-3.5" />
              : <Cloud className="w-3.5 h-3.5" />}
            {saveLabel}
          </span>
          <Badge variant={row.published_at ? 'default' : 'secondary'}>
            {row.published_at ? `published ${format(new Date(row.published_at), 'dd/MM/yyyy')}` : row.status}
          </Badge>
        </div>
      </div>

      <CephImagePicker
        patientId={row.patient_id}
        selectedAssetId={row.image_asset_id}
        onSelect={(id) => void selectImage(id)}
      />

      {!row.image_asset_id ? (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            Select or upload a radiograph above to begin tracing.
          </CardContent>
        </Card>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <CephStageRail stages={stages} value={tab} onChange={setTab} />

          <TabsContent value="tracing" className="mt-3 space-y-3">
            <Card><CardContent className="p-3">{viewControls}</CardContent></Card>
            <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
              <Card><CardContent className="p-3">{canvas}</CardContent></Card>
              <Card><CardContent className="p-4">{panel}</CardContent></Card>
            </div>
          </TabsContent>

          <TabsContent value="measurements" className="mt-3">
            <Card>
              <CardContent className="p-4">
                <CephMeasurements
                  values={measurements}
                  normPack={normPack}
                  calibrated={mmPerPx !== null}
                  customNorms={customNorms}
                  onCustomNorms={setCustomNorms}
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="vto" className="mt-3 space-y-3">
            <Card><CardContent className="p-3">{viewControls}</CardContent></Card>
            <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
              <div className="space-y-3">
                <Card><CardContent className="p-3">{canvas}</CardContent></Card>
                {!!diffRows.length && (
                  <Card>
                    <CardContent className="p-4">
                      <h3 className="text-sm font-medium mb-2">Current vs predicted</h3>
                      <table className="w-full text-xs">
                        <thead><tr className="text-muted-foreground">
                          <th className="text-left font-medium">Parameter</th>
                          <th className="text-right font-medium">Now</th>
                          <th className="text-right font-medium">Predicted</th>
                          <th className="text-right font-medium">Change</th>
                          <th className="text-right font-medium">Norm</th>
                        </tr></thead>
                        <tbody>
                          {diffRows.map((r) => (
                            <tr key={r.key} className="border-t border-border/50">
                              <td className="py-1">{r.name}</td>
                              <td className="text-right">{r.cur.toFixed(r.digits)}</td>
                              <td className="text-right font-medium">{r.pred.toFixed(r.digits)}</td>
                              <td className={`text-right ${r.d > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-sky-600 dark:text-sky-400'}`}>
                                {r.d > 0 ? '+' : ''}{r.d.toFixed(r.digits)}{r.unit}
                              </td>
                              <td className="text-right text-muted-foreground">{r.lo}–{r.hi}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </CardContent>
                  </Card>
                )}
              </div>
              <Card><CardContent className="p-4">{vtoPanel}</CardContent></Card>
            </div>
          </TabsContent>

          <TabsContent value="growth" className="mt-3 grid gap-4 lg:grid-cols-2">
            <Card><CardContent className="p-4">
              <CephGrowthPanel
                growth={growth}
                onChange={setGrowth}
                fma={fma}
                calibrated={mmPerPx !== null}
                calibrationUnlocked={unlock.unlocked}
              />
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <h3 className="text-sm font-medium mb-3">Target-driven VTO</h3>
              <CephSolverPanel
                input={fwdInput}
                packKey={normPack}
                customNorms={customNorms}
                onApply={applySolved}
              />
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="scenarios" className="mt-3">
            <Card><CardContent className="p-4">
              <CephScenarios
                analysisId={row.id}
                vto={vto}
                growth={growth}
                metrics={sim.metrics as Record<string, number | null>}
                onLoad={(v, g) => { setVto(v); setGrowth(g); setTab('vto'); }}
                compareId={compareId}
                onCompare={(id, params) => {
                  setCompareId(id);
                  setCompareVto(id && params?.vto ? { vto: params.vto, growth: params.growth || growth } : null);
                }}
                presentation={presentation}
                onPresentation={setPresentation}
              />
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="photo" className="mt-3">
            <Card><CardContent className="p-4">
              <CephPhotoPanel
                patientId={row.patient_id}
                points={points}
                mmPerPx={mmPerPx}
                photo={photo}
                onChange={setPhoto}
                natW={photoRender.natW}
                natH={photoRender.natH}
                filmW={filmSize.w}
                filmH={filmSize.h}
                plotting={photoPlot}
                onPlotting={setPhotoPlot}
                dragging={photoDragging}
                onDragging={setPhotoDragging}
                report={photoRender.report}
                note={photoRender.note}
                rendering={photoRender.rendering}
              />
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="report" className="mt-3">
            <Card><CardContent className="p-4">
              <CephReportPanel
                analysisId={row.id}
                patientId={row.patient_id}
                planId={row.plan_id}
                publishedAt={row.published_at}
                report={reportInput}
                onPublished={(planId, at) => setRow({ ...row, plan_id: planId, published_at: at, status: 'published' })}
              />
            </CardContent></Card>
          </TabsContent>
        </Tabs>
      )}

      <CephAdminUnlock open={unlock.open} onOpenChange={unlock.setOpen} onUnlocked={() => unlock.setUnlocked(true)} />
    </div>
  );
}
