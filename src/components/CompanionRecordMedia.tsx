/**
 * Renders a patient_companion_records row inside the public companion link.
 * Resolves the storage path → signed URL via the get-companion-asset-url
 * edge function (anon-callable, gated by share token).
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import WatermarkedImage from './WatermarkedImage';

interface Props {
  recordId: string;
  token: string;
  kind?: string | null;
  title: string;
  allowDownload: boolean;
}

export default function CompanionRecordMedia({ recordId, token, kind, title, allowDownload }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [resolvedKind, setResolvedKind] = useState<string>(kind || 'other');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase.functions.invoke('get-companion-asset-url', {
        body: { token, record_id: recordId },
      });
      if (!alive) return;
      if (error || !data?.url) { setErr('Could not load media'); return; }
      setUrl(data.url);
      if (data.kind) setResolvedKind(data.kind);
    })();
    return () => { alive = false; };
  }, [recordId, token]);

  if (err) return <p className="text-xs text-destructive">{err}</p>;
  if (!url) return <div className="h-32 bg-muted rounded-md animate-pulse" />;

  if (resolvedKind === 'image') {
    return <WatermarkedImage src={url} alt={title} allowDownload={allowDownload} className="rounded-md max-w-full" />;
  }
  if (resolvedKind === 'video') {
    return <video src={url} controls className="rounded-md max-w-full" controlsList={allowDownload ? undefined : 'nodownload'} />;
  }
  if (resolvedKind === 'audio') {
    return <audio src={url} controls className="w-full" controlsList={allowDownload ? undefined : 'nodownload'} />;
  }
  // pdf / other → link
  return (
    <a href={url} target="_blank" rel="noreferrer" className="text-primary text-xs underline">
      Open {resolvedKind === 'pdf' ? 'PDF' : 'file'}
    </a>
  );
}