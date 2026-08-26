/**
 * CephAnalysis — the analysis workspace shell (Turn 2).
 *
 * Access: reading/writing this row is governed entirely by the RLS policy on
 * `ceph_analyses`, which delegates to can_access_patient. This page performs no
 * access check of its own — an unauthorised analysis simply returns no row.
 *
 * Turn 3 replaces the tracing placeholder with landmark placement, calibration,
 * norm packs and computed measurements.
 */
import { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Loader2, Ruler } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import CephImagePicker from '@/components/ceph/CephImagePicker';
import { useAssetUrl } from '@/hooks/useAssetUrl';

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
}

export default function CephAnalysis() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const navigate = useNavigate();
  const [row, setRow] = useState<Analysis | null>(null);
  const [patientName, setPatientName] = useState<string>('');
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [savingTitle, setSavingTitle] = useState(false);

  const imageUrl = useAssetUrl(imagePath, 900);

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
      .select('id, patient_id, plan_id, image_asset_id, title, norm_pack, status, published_at, updated_at')
      .eq('id', analysisId)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error) { setErr(error.message); setLoading(false); return; }
    if (!data) { setErr('This analysis does not exist, or you do not have access to its project.'); setLoading(false); return; }
    const a = data as Analysis;
    setRow(a);
    const { data: pat } = await supabase
      // soft-delete-ok: label for the analysis's own project, archived included
      .from('patients').select('patient_name').eq('id', a.patient_id).maybeSingle();
    setPatientName(pat?.patient_name || 'Project');
    await resolveImage(a.image_asset_id);
    setLoading(false);
  }, [analysisId, resolveImage]);

  useEffect(() => { void load(); }, [load]);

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
        <Badge variant={row.published_at ? 'default' : 'secondary'}>
          {row.published_at ? `published ${format(new Date(row.published_at), 'dd/MM/yyyy')}` : row.status}
        </Badge>
      </div>

      <CephImagePicker
        patientId={row.patient_id}
        selectedAssetId={row.image_asset_id}
        onSelect={(id) => void selectImage(id)}
      />

      <Card>
        <CardContent className="p-4 space-y-3">
          <h2 className="font-medium">Tracing</h2>
          {row.image_asset_id ? (
            <>
              <div className="rounded-md border bg-muted/40 overflow-hidden max-h-[70vh] flex items-center justify-center">
                {imageUrl
                  ? <img src={imageUrl} alt={`Cephalogram for ${patientName}`} className="max-h-[70vh] w-auto object-contain" />
                  : <div className="p-10 text-sm text-muted-foreground">Resolving image…</div>}
              </div>
              <p className="text-sm text-muted-foreground">
                Landmark placement, calibration, norm packs and measurements arrive in the next
                step. The image and project selection made here are already saved.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Select or upload a radiograph above to enable tracing.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
