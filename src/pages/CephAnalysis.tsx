/**
 * CephAnalysis — the analysis workspace (Turn 3: tracing + measurements).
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
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { useCephAutosave } from '@/hooks/useCephAutosave';
import { LANDMARKS, type Points } from '@/lib/ceph/landmarks';
import { calibrationFrom, computeAll } from '@/lib/ceph/measure';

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
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const placeOrder = useRef<string[]>([]);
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
      .select('id, patient_id, plan_id, image_asset_id, title, norm_pack, status, published_at, updated_at, landmarks, calibration')
      .eq('id', analysisId)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error) { setErr(error.message); setLoading(false); return; }
    if (!data) { setErr('This analysis does not exist, or you do not have access to its project.'); setLoading(false); return; }
    const a = data as unknown as Analysis;
    setRow(a);
    const pts = asPoints(a.landmarks);
    setPoints(pts);
    placeOrder.current = Object.keys(pts);
    const cal = (a.calibration || {}) as { knownMm?: number | null };
    setKnownMm(typeof cal.knownMm === 'number' ? cal.knownMm : null);
    setNormPack(a.norm_pack || 'default');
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
  useEffect(() => { console.log('CEPHDBG', LANDMARKS.length, Object.keys(points).length, activeKey); }, [points, activeKey]);


  // Autosave whenever the tracing document changes.
  useEffect(() => {
    if (!hydrated.current || !row) return;
    queue({
      landmarks: points,
      calibration: { mmPerPx, knownMm },
      measurements: measurements as Record<string, number | null>,
      norm_pack: normPack,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, knownMm, normPack, mmPerPx]);

  const place = (key: string, x: number, y: number) => {
    placeOrder.current = [...placeOrder.current.filter((k) => k !== key), key];
    setPoints((p) => ({ ...p, [key]: { x, y } }));
  };
  const move = (key: string, x: number, y: number) => setPoints((p) => ({ ...p, [key]: { x, y } }));
  const clearPoint = (key: string) => {
    placeOrder.current = placeOrder.current.filter((k) => k !== key);
    setPoints((p) => { const n = { ...p }; delete n[key]; return n; });
  };
  const undoLast = () => {
    const last = placeOrder.current[placeOrder.current.length - 1];
    if (last) clearPoint(last);
  };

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

  return (
    <div className="p-4 md:p-6 space-y-4">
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

          <TabsContent value="tracing" className="mt-3">
            <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
              <Card>
                <CardContent className="p-3">
                  {imageUrl ? (
                    <CephTracingCanvas
                      imageUrl={imageUrl}
                      points={points}
                      activeKey={activeKey}
                      onPlace={place}
                      onMove={move}
                      onUndo={undoLast}
                    />
                  ) : (
                    <div className="p-10 text-sm text-muted-foreground">Resolving image…</div>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <CephLandmarkPanel
                    points={points}
                    activeKey={activeKey}
                    onActivate={setPickedKey}
                    onClear={clearPoint}
                    knownMm={knownMm}
                    onKnownMm={setKnownMm}
                    mmPerPx={mmPerPx}
                    normPack={normPack}
                    onNormPack={setNormPack}
                  />
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="measurements" className="mt-3">
            <Card>
              <CardContent className="p-4">
                <CephMeasurements
                  values={measurements}
                  normPack={normPack}
                  calibrated={mmPerPx !== null}
                />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
