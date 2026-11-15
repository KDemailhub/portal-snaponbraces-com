/**
 * ThumbnailPickerSheet — let admins/editors change a project's or
 * settings-entity's thumbnail. Two tabs:
 *   • Upload — pick a new image, uploaded through `uploadAsset`.
 *   • From media — choose from any image already linked to that project.
 * Persists the chosen URL to `<table>.thumbnail_url`.
 */
import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Loader2, Upload, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { uploadAsset } from '@/services/assets';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { Badge } from '@/components/ui/badge';
import { THUMBNAIL_FALLBACK_TAGS } from '@/lib/tag-presets';
import PendingFilePreview from '@/components/PendingFilePreview';

type MediaRow = { id: string; file_url: string; file_name?: string | null; tags?: string[] | null };

/**
 * One media tile. Asset URLs live in a private bucket, so the raw `file_url`
 * cannot render directly — it must be signed first, otherwise the grid shows
 * empty boxes with no way to tell the images apart.
 */
function MediaTile({ item, disabled, onPick }: { item: MediaRow; disabled?: boolean; onPick: () => void }) {
  const url = useAssetUrl(item.file_url);
  const tags = (item.tags || []).filter(Boolean);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      title={[item.file_name, ...tags].filter(Boolean).join(' · ')}
      className="text-left rounded border hover:ring-2 hover:ring-primary transition disabled:opacity-50 overflow-hidden"
    >
      <div className="aspect-square bg-muted flex items-center justify-center">
        {url
          ? <img src={url} alt={item.file_name || 'media'} className="w-full h-full object-cover" />
          : <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
      </div>
      <div className="p-1 space-y-0.5">
        <p className="text-[10px] truncate text-muted-foreground">{item.file_name || 'Untitled'}</p>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-0.5">
            {tags.slice(0, 2).map((t) => (
              <Badge key={t} variant="secondary" className="px-1 py-0 text-[9px] leading-4">{t}</Badge>
            ))}
            {tags.length > 2 && <span className="text-[9px] text-muted-foreground">+{tags.length - 2}</span>}
          </div>
        )}
      </div>
    </button>
  );
}

/** Current-thumbnail preview, signed the same way as the grid tiles. */
function CurrentThumb({ url }: { url: string }) {
  const signed = useAssetUrl(url);
  return signed
    ? <img src={signed} alt="current" className="w-12 h-12 rounded object-cover border" />
    : <div className="w-12 h-12 rounded border bg-muted flex items-center justify-center"><Loader2 className="w-3 h-3 animate-spin text-muted-foreground" /></div>;
}

type TableName = 'patients' | 'settings_entities' | 'profiles' | 'organisations';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  entityId: string;
  /** Which table holds the `thumbnail_url` column. */
  table: TableName;
  /** For 'profiles' the row key is `user_id`, otherwise `id`. */
  idColumn?: 'id' | 'user_id';
  /** Optional patient id — when set, the "From media" tab lists media linked to this patient. */
  patientId?: string | null;
  currentUrl?: string | null;
  onSaved?: (url: string | null) => void;
}

export default function ThumbnailPickerSheet({
  open, onOpenChange, entityId, table, idColumn = 'id', patientId, currentUrl, onSaved,
}: Props) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'upload' | 'media'>('upload');
  const [busy, setBusy] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [mediaList, setMediaList] = useState<MediaRow[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (tab !== 'media') return;
    const caseId = patientId || (table === 'patients' ? entityId : null);
    if (!caseId) { setMediaList([]); return; }
    setLoadingMedia(true);
    supabase
      .from('assets')
      .select('id, file_url, file_type, file_name:original_name, tags')
      .eq('case_id', caseId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data }) => {
        const imgs = (data || []).filter((r: any) => (r.file_type || '').startsWith('image/') && r.file_url);
        // Same priority as the automatic resolver, so the recommended shot is first.
        const rank = (r: any) => {
          const tags = (r.tags || []).map((t: string) => t.toLowerCase());
          const i = THUMBNAIL_FALLBACK_TAGS.findIndex(t => tags.includes(t.toLowerCase()));
          return i === -1 ? THUMBNAIL_FALLBACK_TAGS.length : i;
        };
        setMediaList([...imgs].sort((a, b) => rank(a) - rank(b)) as any);
        setLoadingMedia(false);
      });
  }, [open, tab, patientId, entityId, table]);

  const persist = async (url: string | null) => {
    setBusy(true);
    try {
      const { error } = await supabase
        .from(table as any)
        .update({ thumbnail_url: url } as any)
        .eq(idColumn, entityId);
      if (error) throw error;
      toast.success(url ? 'Thumbnail updated' : 'Thumbnail cleared');
      // Bust any cached thumbnails so list/card views refresh immediately.
      queryClient.invalidateQueries({ queryKey: ['entity-thumbnails'] });
      onSaved?.(url);
      onOpenChange(false);
      return true;
    } catch (err: any) {
      toast.error(err.message || 'Failed to update thumbnail');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const safe = await snapshotPickedFile(file);
      setPendingFile(safe);
    } catch (err: any) {
      toast.error(friendlyUploadError(err, file.name));
    } finally { setBusy(false); }
  };

  const uploadPending = async () => {
    if (!pendingFile) return;
    setBusy(true);
    try {
      const up = await uploadAsset(pendingFile, {
        context: table === 'patients' ? 'patient' : 'generic',
        caseId: patientId || (table === 'patients' ? entityId : null),
        folder: `thumbnails/${table}/${entityId}`,
        tags: ['thumbnail', `${table}:${entityId}`],
      });
      const saved = await persist(up.file_url);
      if (saved) setPendingFile(null);
    } catch (err: any) {
      toast.error(friendlyUploadError(err, pendingFile.name));
    } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[min(420px,100vw)] sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Change thumbnail</SheetTitle>
          <SheetDescription>Upload a new image or pick from this project's existing media.</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          {currentUrl && (
            <div className="flex items-center gap-2 text-xs">
              <CurrentThumb url={currentUrl} />
              <span className="text-muted-foreground">Current thumbnail</span>
              <Button size="sm" variant="ghost" className="ml-auto h-7 text-destructive" onClick={() => persist(null)} disabled={busy}>
                <X className="w-3 h-3 mr-1" /> Remove
              </Button>
            </div>
          )}

          <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
            <TabsList className="grid grid-cols-2 w-full">
              <TabsTrigger value="upload">Upload</TabsTrigger>
              <TabsTrigger value="media">From media</TabsTrigger>
            </TabsList>

            <TabsContent value="upload" className="mt-3">
              <label className="block">
                <div className="border-2 border-dashed border-border rounded-lg p-6 text-center text-sm text-muted-foreground hover:bg-muted/40 cursor-pointer">
                  {busy ? <Loader2 className="w-5 h-5 mx-auto animate-spin" /> : <><Upload className="w-5 h-5 mx-auto mb-2" />Click to choose an image</>}
                </div>
                <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {pendingFile && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border p-2">
                  <PendingFilePreview file={pendingFile} className="max-w-[14rem] text-xs" />
                  <Button size="sm" className="ml-auto" onClick={uploadPending} disabled={busy}>Save thumbnail</Button>
                  <Button size="sm" variant="ghost" onClick={() => setPendingFile(null)} disabled={busy}>Remove</Button>
                </div>
              )}
            </TabsContent>

            <TabsContent value="media" className="mt-3">
              {loadingMedia ? (
                <div className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="w-4 h-4 mx-auto animate-spin" /></div>
              ) : mediaList.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No images linked to this project yet.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2 max-h-[60vh] overflow-y-auto">
                  {mediaList.map((m) => (
                    <MediaTile key={m.id} item={m} disabled={busy} onPick={() => persist(m.file_url)} />
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}