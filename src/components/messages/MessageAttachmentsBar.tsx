/**
 * Compose-time attachments bar for the Messages composer + patient portal
 * message composer. Lets the user add files from disk OR pick an existing
 * asset from the library (no re-upload — uses sha-256 dedup via the
 * uploadMessageAttachment helper which also handles the link).
 */
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Paperclip, FolderOpen, X, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { uploadMessageAttachment, MessageAttachment } from '@/lib/message-attachments';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { undoToast } from '@/lib/undo-toast';
import AssetLibraryPicker from './AssetLibraryPicker';
import { SignedLink } from '@/components/SignedImage';

interface Props {
  caseId: string | null;
  tags?: string[];
  value: MessageAttachment[];
  onChange: (next: MessageAttachment[]) => void;
  /** Disable the controls while the parent is busy sending. */
  disabled?: boolean;
}

export default function MessageAttachmentsBar({ caseId, tags, value, onChange, disabled }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const next = [...value];
      for (const f of Array.from(files)) {
        try {
          // Read the bytes immediately: a phone can release its reference to a
          // just-picked photo, and reading it later is what produced the
          // storage-sounding "the object can not be found here".
          const safe = await snapshotPickedFile(f);
          const att = await uploadMessageAttachment(safe, { caseId, tags });
          // Skip if user attached the same file twice in this composer session.
          if (!next.find(n => n.asset_id === att.asset_id)) next.push(att);
        } catch (e: any) {
          toast.error(friendlyUploadError(e, f.name));
        }
      }
      onChange(next);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <Button type="button" variant="outline" size="sm" disabled={disabled || uploading} onClick={() => fileRef.current?.click()}>
          {uploading ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Paperclip className="w-3.5 h-3.5 mr-1.5" />}
          Attach file
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={disabled || uploading} onClick={() => setPickerOpen(true)}>
          <FolderOpen className="w-3.5 h-3.5 mr-1.5" /> From library
        </Button>
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }}
        />
      </div>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map(att => (
            <div key={att.asset_id} className="flex items-center gap-2 px-2 py-1 rounded-md bg-muted/40 border border-border/50 text-xs">
              <SignedLink href={att.storage_path} className="truncate max-w-[14rem]" title={att.name}>{att.name}</SignedLink>
              <button type="button" disabled={disabled} onClick={() => {
                const idx = value.findIndex(a => a.asset_id === att.asset_id);
                onChange(value.filter(a => a.asset_id !== att.asset_id));
                undoToast({ message: `Removed ${att.name}`, onUndo: () => {
                  const next = [...value.filter(a => a.asset_id !== att.asset_id)];
                  next.splice(Math.max(0, idx), 0, att);
                  onChange(next);
                } });
              }} className="text-muted-foreground hover:text-destructive">
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      <AssetLibraryPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        caseId={caseId}
        excludeAssetIds={value.map(v => v.asset_id)}
        onPick={(att) => {
          if (!value.find(n => n.asset_id === att.asset_id)) onChange([...value, att]);
          setPickerOpen(false);
        }}
      />
    </div>
  );
}