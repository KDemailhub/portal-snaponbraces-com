/**
 * CephAnalysis — the analysis workspace (Turn 4: full tracing workspace).
 *
 * Access: reading/writing this row is governed entirely by the RLS policy on
 * `ceph_analyses`, which delegates to can_access_patient. This page performs no
 * access check of its own — an unauthorised analysis simply returns no row.
 *
 * Analysis state is server-side: landmarks, calibration, measurements and the
 * norm pack autosave to the same row, so leaving mid-way resumes cleanly.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ArrowLeft, Cloud, CloudOff, Loader2, Ruler } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import CephImagePicker from '@/components/ceph/CephImagePicker';
import CephTracingCanvas from '@/components/ceph/CephTracingCanvas';
import CephLandmarkPanel from '@/components/ceph/CephLandmarkPanel';
import CephMeasurements from '@/components/ceph/CephMeasurements';
import CephViewControls from '@/components/ceph/CephViewControls';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { useCephAutosave } from '@/hooks/useCephAutosave';
import { ALL_LAYERS_ON, LANDMARKS, type Points, type TraceLayer } from '@/lib/ceph/landmarks';
import { calibrationFrom, computeAll } from '@/lib/ceph/measure';
import type { CustomNorms } from '@/lib/ceph/norms';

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

export default function CephAnalysis() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const navigate = useNavigate();
  const [row, setRow] = useState<Analysis | null>(null);
  const [patientName, setPatientName] = useState<string>('');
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
  const undoStack = useRef<Points[]>([]);
  const redoStack = useRef<Points[]>([]);
  const [historyTick, setHistoryTick] = useState(0);
  const hydrated = useRef(false);

  const imageUrl = useAssetUrl(imagePath, 900);
  const { status: saveStatus, savedAt, queue } = useCephAutosave(analysisId);

  const mmPerPx = useMemo(() => calibrationFrom(points, knownMm), [points, knownMm]);
  const measurements = useMemo(() => computeAll(points, mmPerPx), [points, mmPerPx]);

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
    const pts = asPoints(a.landmarks);
    setPoints(pts);
    undoStack.current = []; redoStack.current = [];
    const cal = (a.calibration || {}) as { knownMm?: number | null };
    setKnownMm(typeof cal.knownMm === 'number' ? cal.knownMm : null);
    setNormPack(a.norm_pack || 'default');
    const doc = (a.tracing || {}) as { customNorms?: CustomNorms };
    setCustomNorms(doc.customNorms && typeof doc.customNorms === 'object' ? doc.customNorms : {});
    const { data: pat } = await supabase
      // soft-delete-ok: label for the analysis's own project, archived included
      .from('patients').select('patient_name').eq('id', a.patient_id).maybeSingle();
    setPatientName(pat?.patient_name || 'Project');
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

  // Autosave whenever the tracing document changes.
  useEffect(() => {
    if (!hydrated.current || !row) return;
    queue({
      landmarks: points,
      calibration: { mmPerPx, knownMm },
      measurements: measurements as Record<string, number | null>,
      norm_pack: normPack,
      tracing: { customNorms },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, knownMm, normPack, mmPerPx, customNorms]);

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
        case ' ': case 'n': case 'N': e.preventDefault(); step(1); break;
        case 'p': case 'P': e.preventDefault(); step(-1); break;
        case 't': case 'T': setShowTracing((v) => !v); break;
        case 'l': case 'L': setShowLabels((v) => !v); break;
        case 'f': case 'F': setFullscreen((v) => !v); break;
        case 'Escape': setFullscreen(false); break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nudge, selectedKey, points, clearPoint, step, undo, redo]);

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
        <Card><CardContent className="p-6 text-sm">{err}</CardContent></Card>
      </div>
    );
  }

  const saveLabel =
    saveStatus === 'saving' ? 'Saving…'
      : saveStatus === 'pending' ? 'Unsaved changes'
        : saveStatus === 'offline' ? 'Offline — will save when back'
          : saveStatus === 'error' ? 'Save failed'
            : savedAt ? `Saved ${format(savedAt, 'HH:mm:ss')}` : 'All changes saved automatically';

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
        <div className="flex-1 min-h-0 grid lg:grid-cols-[1fr_320px]">
          <div className="min-h-0 overflow-auto p-3">{canvas}</div>
          <div className="border-l overflow-y-auto p-4">{panel}</div>
        </div>
      </div>
    );
  }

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
        <Tabs defaultValue="tracing">
          <TabsList>
            <TabsTrigger value="tracing">Tracing</TabsTrigger>
            <TabsTrigger value="measurements">Measurements</TabsTrigger>
          </TabsList>

          <TabsContent value="tracing" className="mt-3 space-y-3">
            <Card><CardContent className="p-3">{viewControls}</CardContent></Card>
            <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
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
        </Tabs>
      )}
    </div>
  );
}
