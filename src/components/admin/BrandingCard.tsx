/**
 * BrandingCard — admin-only Settings card for project-wide branding:
 *   - logo upload (branding bucket)
 *   - watermark text, opacity, position
 *   - "Allow companion download" toggle
 *
 * Stored in the public.branding_settings singleton row (scope='global').
 */
import { useEffect, useState } from 'react';
import { checkUpload } from '@/lib/upload-limits';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Image as ImageIcon, Loader2, Save, Upload } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import WatermarkedImage, { primeBrandingCache } from '@/components/WatermarkedImage';
import { toast } from 'sonner';

// Inline SVG used as the live-preview tile background. Reflects what viewers
// see on a real plan/journey image with the current watermark settings.
const PREVIEW_SAMPLE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#cbd5e1"/><stop offset="1" stop-color="#475569"/>
      </linearGradient></defs>
      <rect width="320" height="200" fill="url(#g)"/>
      <text x="50%" y="50%" text-anchor="middle" dy=".3em" font-family="system-ui" font-size="14" fill="#0f172a" opacity="0.55">Sample image</text>
    </svg>`,
  );

interface Branding {
  id?: string;
  logo_url: string | null;
  watermark_text: string;
  watermark_opacity: number;
  watermark_position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'tiled';
  allow_companion_download: boolean;
}

const empty: Branding = {
  logo_url: null,
  watermark_text: '',
  watermark_opacity: 0.25,
  watermark_position: 'bottom-right',
  allow_companion_download: false,
};

export default function BrandingCard() {
  const [b, setB] = useState<Branding>(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('branding_settings')
        .select('id, logo_url, watermark_text, watermark_opacity, watermark_position, allow_companion_download')
        .eq('scope', 'global')
        .maybeSingle();
      if (data) setB(data as Branding);
      setLoading(false);
    })();
  }, []);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase
      .from('branding_settings')
      .upsert({
        scope: 'global',
        logo_url: b.logo_url,
        watermark_text: b.watermark_text || '',
        watermark_opacity: b.watermark_opacity,
        watermark_position: b.watermark_position,
        allow_companion_download: b.allow_companion_download,
        updated_at: new Date().toISOString(),
      } as any, { onConflict: 'scope' });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    // Seed in-memory cache so admin's own preview tab reflects changes immediately.
    primeBrandingCache({
      logo_url: b.logo_url,
      watermark_text: b.watermark_text || '',
      watermark_opacity: b.watermark_opacity,
      watermark_position: b.watermark_position,
      allow_companion_download: b.allow_companion_download,
    } as any);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('branding:changed'));
    toast.success('Branding saved');
  };

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const problem = checkUpload('branding', file);
      if (problem) throw new Error(problem);
      // Read the bytes now — a picked image's reference can go stale on mobile.
      const safe = await snapshotPickedFile(file);
      const ext = file.name.split('.').pop() || 'png';
      const path = `logo-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('branding').upload(path, safe, { upsert: true, contentType: safe.type });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('branding').getPublicUrl(path);
      setB((prev) => ({ ...prev, logo_url: pub.publicUrl }));
      toast.success('Logo uploaded — remember to save');
    } catch (e: any) {
      toast.error(friendlyUploadError(e, file.name));
    }
    setUploading(false);
  };

  if (loading) return (
    <Card><CardContent className="py-6 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></CardContent></Card>
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <ImageIcon className="w-4 h-4" /> Branding & watermark
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-xs text-muted-foreground">
          Applies to images shown on companion links and shared journey/plan reports.
        </p>

        {/* Logo */}
        <div className="space-y-2">
          <Label className="text-xs">Logo</Label>
          <div className="flex items-center gap-3">
            {b.logo_url ? (
              <img src={b.logo_url} alt="logo" className="h-12 w-12 object-contain rounded border bg-background" />
            ) : (
              <div className="h-12 w-12 rounded border bg-muted flex items-center justify-center text-[10px] text-muted-foreground">No logo</div>
            )}
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="file" accept="image/*" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
              <Button asChild size="sm" variant="outline" disabled={uploading}>
                <span>{uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />} <span className="ml-1">Upload</span></span>
              </Button>
            </label>
            {b.logo_url && (
              <Button size="sm" variant="ghost" onClick={() => setB((p) => ({ ...p, logo_url: null }))}>Clear</Button>
            )}
          </div>
        </div>

        {/* Watermark text */}
        <div className="space-y-2">
          <Label className="text-xs">Watermark text</Label>
          <Input value={b.watermark_text} onChange={(e) => setB((p) => ({ ...p, watermark_text: e.target.value }))} placeholder="SnapOn Braces" className="h-8" />
        </div>

        {/* Position */}
        <div className="space-y-2">
          <Label className="text-xs">Position</Label>
          <Select value={b.watermark_position} onValueChange={(v) => setB((p) => ({ ...p, watermark_position: v as any }))}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="bottom-right">Bottom right</SelectItem>
              <SelectItem value="bottom-left">Bottom left</SelectItem>
              <SelectItem value="top-right">Top right</SelectItem>
              <SelectItem value="top-left">Top left</SelectItem>
              <SelectItem value="center">Center</SelectItem>
              <SelectItem value="tiled">Tiled (full coverage)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Opacity */}
        <div className="space-y-2">
          <div className="flex justify-between"><Label className="text-xs">Opacity</Label><span className="text-[10px] text-muted-foreground">{Math.round(b.watermark_opacity * 100)}%</span></div>
          <Slider value={[b.watermark_opacity]} min={0.05} max={1} step={0.05}
            onValueChange={([v]) => setB((p) => ({ ...p, watermark_opacity: v }))} />
        </div>

        {/* Companion download */}
        <div className="flex items-start justify-between gap-3 pt-2 border-t">
          <div>
            <Label className="text-xs">Allow companion download</Label>
            <p className="text-[10px] text-muted-foreground mt-1 leading-snug">
              When off, the companion mini-app suppresses right-click and drag, and the explicit download button serves the watermarked copy only.
            </p>
          </div>
          <Switch checked={b.allow_companion_download} onCheckedChange={(v) => setB((p) => ({ ...p, allow_companion_download: v }))} />
        </div>

        {/* Live preview — exactly what viewers see on a shared image */}
        <div className="space-y-2 pt-2 border-t">
          <Label className="text-xs">Live preview</Label>
          <div className="rounded border bg-muted/30 p-3 flex justify-center">
            <WatermarkedImage
              src={PREVIEW_SAMPLE}
              alt="Watermark preview"
              allowDownload={b.allow_companion_download}
              brandingOverride={{
                logo_url: b.logo_url,
                watermark_text: b.watermark_text || '',
                watermark_opacity: b.watermark_opacity,
                watermark_position: b.watermark_position,
                allow_companion_download: b.allow_companion_download,
              }}
              className="max-w-[320px]"
            />
          </div>
          <p className="text-[10px] text-muted-foreground leading-snug">
            Updates instantly. Save to apply to all share links. Already-open viewer tabs need a refresh.
          </p>
        </div>

        <div className="flex justify-end pt-2 border-t">
          <Button size="sm" onClick={save} disabled={saving} className="gap-1">
            {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
