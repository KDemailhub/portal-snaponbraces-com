/**
 * CephImagePicker — chooses the radiograph an analysis works on.
 *
 * Existing project images come from `assets` (RLS-scoped, capped) and are
 * offered first, ceph-looking ones sorted to the front by existing tags and
 * category. New files go through the SAME `uploadAsset` path with the same
 * bucket limits and the same `asset_links` write. No new upload path.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Loader2, Upload, ImageIcon, Check } from 'lucide-react';
import { toast } from 'sonner';

export interface CephAsset { id: string; file_url: string; original_name: string | null; tags: string[] | null }

const CEPH_HINTS = ['lateral_ceph', 'lateral ceph', 'ceph', 'radiograph', 'xray', 'x-ray', 'opg'];

function cephScore(a: CephAsset): number {
  const hay = `${a.original_name || ''} ${(a.tags || []).join(' ')}`.toLowerCase();
  return CEPH_HINTS.some((h) => hay.includes(h)) ? 0 : 1;
}

function Thumb({ asset, selected, onPick }: { asset: CephAsset; selected: boolean; onPick: () => void }) {
  const url = useAssetUrl(asset.file_url, 600);
  return (
    <button
      type="button"
      onClick={onPick}
      className={`relative rounded-md overflow-hidden border text-left ${selected ? 'border-primary ring-2 ring-primary/40' : 'border-border hover:border-primary/50'}`}
    >
      <div className="aspect-[4/5] bg-muted flex items-center justify-center">
        {url
          ? <img src={url} alt={asset.original_name || 'Project radiograph'} className="w-full h-full object-cover" loading="lazy" />
          : <ImageIcon className="w-6 h-6 text-muted-foreground" />}
      </div>
      <div className="px-2 py-1 text-xs truncate">{asset.original_name || 'Image'}</div>
      {selected && (
        <span className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-0.5">
          <Check className="w-3 h-3" />
        </span>
      )}
    </button>
  );
}

export default function CephImagePicker({
  patientId,
  selectedAssetId,
  onSelect,
}: {
  patientId: string;
  selectedAssetId: string | null;
  onSelect: (assetId: string) => void;
}) {
  const [assets, setAssets] = useState<CephAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from('assets')
      .select('id, file_url, original_name, tags, file_type')
      .eq('case_id', patientId)
      .eq('is_deleted', false)
      .like('file_type', 'image/%')
      .order('created_at', { ascending: false })
      .limit(100);
    const list = ((data || []) as CephAsset[]).sort((a, b) => cephScore(a) - cephScore(b));
    setAssets(list);
    setLoading(false);
  }, [patientId]);

  useEffect(() => { void load(); }, [load]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const up = await uploadAsset(file, {
        context: 'patient',
        caseId: patientId,
        tags: ['lateral_ceph', 'radiograph'],
        category: 'Image',
      });
      await linkAssetTo(up.asset_id, 'patient', patientId);
      await load();
      onSelect(up.asset_id);
      toast.success(up.reused ? 'Existing image reused' : 'Image uploaded');
    } catch (e) {
      toast.error((e as Error).message || 'Upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-medium">Radiograph</h2>
            <p className="text-xs text-muted-foreground">
              Pick an image already on this project, or upload one.
            </p>
          </div>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <Button variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}
              Upload
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading project images…
          </div>
        ) : assets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This project has no images yet — upload a lateral cephalogram to begin.
          </p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {assets.map((a) => (
              <Thumb
                key={a.id}
                asset={a}
                selected={a.id === selectedAssetId}
                onPick={() => onSelect(a.id)}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
