/**
 * <SignedVideo /> — <video> wrapper that resolves a private case-files path
 * or legacy public URL into a fresh signed URL. Falls through unchanged for
 * blob:/data:/external URLs.
 */
import { VideoHTMLAttributes } from 'react';
import { FileWarning } from 'lucide-react';
import { useAssetUrl, useResolvedAssetUrl } from '@/hooks/useAssetUrl';
import { cn } from '@/lib/utils';

interface Props extends Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src: string | null | undefined;
}

export function SignedVideo({ src, className, ...rest }: Props) {
  const { url, loading, error } = useResolvedAssetUrl(src);
  if (loading) return <div className={cn('bg-muted animate-pulse rounded-lg', className)} aria-label="loading" />;
  if (!url || error) {
    return (
      <div className={cn('bg-muted/40 flex flex-col items-center justify-center text-muted-foreground text-[10px] gap-1 p-2 rounded-lg', className)} title="File unavailable">
        <FileWarning className="w-4 h-4 opacity-60" />
        <span className="opacity-70">Unavailable</span>
      </div>
    );
  }
  return <video src={url} className={className} {...rest} />;
}

interface AudioProps extends Omit<React.AudioHTMLAttributes<HTMLAudioElement>, 'src'> {
  src: string | null | undefined;
}

export function SignedAudio({ src, className, controls = true, ...rest }: AudioProps) {
  const resolved = useAssetUrl(src);
  if (!resolved) return <div className={cn('h-10 bg-muted rounded-lg', className)} aria-label="loading" />;
  return <audio src={resolved} controls={controls} className={cn('w-full', className)} {...rest} />;
}
