/**
 * One attachment inside a message thread.
 *
 * Rules this component exists to enforce:
 *  - it never throws on a malformed or legacy attachment row
 *  - a file it cannot resolve is shown as "unavailable", and the message text
 *    around it keeps rendering
 */
import { useEffect, useState } from 'react';
import { FileText, ExternalLink, AlertCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useResolvedAssetUrl } from '@/hooks/useAssetUrl';
import { NormalisedAttachment, attachmentKind } from '@/lib/message-attachment-view';
import type { PreviewFile } from '@/components/FilePreviewModal';
import { Button } from '@/components/ui/button';

interface Props {
  attachment: NormalisedAttachment;
  onPreview: (file: PreviewFile) => void;
}

export default function MessageAttachmentItem({ attachment, onPreview }: Props) {
  // Rows that recorded only an asset id still point at a real file: look the
  // stored location up, then sign it like any other path.
  const [fromAsset, setFromAsset] = useState<string | null>(null);
  const [assetMissing, setAssetMissing] = useState(false);
  const needsLookup = !attachment.path && !!attachment.assetId;
  useEffect(() => {
    if (!needsLookup) return;
    let alive = true;
    supabase.from('assets').select('file_url').eq('id', attachment.assetId!).maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data?.file_url) {
          if (!attachment.url) setAssetMissing(true);
        } else setFromAsset(data.file_url);
      });
    return () => { alive = false; };
  }, [needsLookup, attachment.assetId, attachment.url]);

  // Resolve every stored reference, including old signed URLs and bare paths.
  // A fresh asset-row path wins when an old URL has expired.
  const resolved = useResolvedAssetUrl(attachment.path || fromAsset || attachment.url);
  const url = resolved.url;
  const kind = attachmentKind(attachment.type);

  if (attachment.unavailable || assetMissing || resolved.error) {
    return (
      <div className="mt-1 min-w-0 flex items-center gap-1.5 px-2 py-1 rounded bg-background/50 border border-border/50 text-xs w-full max-w-[220px]">
        <AlertCircle className="w-3 h-3 shrink-0 text-muted-foreground" />
        <span className="truncate" title={attachment.name}>{attachment.name}</span>
        <span className="text-[10px] text-muted-foreground shrink-0">unavailable</span>
      </div>
    );
  }

  if (!url) {
    return (
      <div className="mt-1 text-xs opacity-70 truncate max-w-[220px]" title={attachment.name}>
        {attachment.name} — {resolved.loading ? 'loading…' : 'unavailable'}
      </div>
    );
  }

  const open = () => onPreview({ name: attachment.name, url, type: attachment.type, size: attachment.size });

  return (
    <div className="mt-1">
      {kind === 'image' ? (
        <img
          src={url}
          alt={attachment.name}
          className="w-auto max-w-full sm:max-w-[200px] max-h-[150px] rounded object-cover cursor-pointer hover:opacity-80 transition-opacity"
          onClick={open}
        />
      ) : kind === 'video' ? (
        <video src={url} controls className="max-w-full sm:max-w-[250px] max-h-[150px] rounded cursor-pointer" onClick={open} />
      ) : (
        <Button variant="ghost"
          onClick={open}
          className="min-w-0 flex items-center gap-1.5 px-2 py-1 h-auto min-h-11 rounded bg-background/50 hover:bg-background text-xs border border-border/50 w-full max-w-[220px]"
        >
          <FileText className="w-3 h-3 shrink-0" />
          <span className="truncate">{attachment.name}</span>
          <ExternalLink className="w-3 h-3 shrink-0" />
        </Button>
      )}
    </div>
  );
}
