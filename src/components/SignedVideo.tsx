/**
 * <SignedVideo /> — <video> wrapper that resolves a private case-files path
 * or legacy public URL into a fresh signed URL. Falls through unchanged for
 * blob:/data:/external URLs.
 */
import { VideoHTMLAttributes } from 'react';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { cn } from '@/lib/utils';

interface Props extends Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src: string | null | undefined;
}

export function SignedVideo({ src, className, ...rest }: Props) {
  const resolved = useAssetUrl(src);
  if (!resolved) return <div className={cn('bg-muted rounded-lg', className)} aria-label="loading" />;
  return <video src={resolved} className={className} {...rest} />;
}

interface AudioProps extends Omit<React.AudioHTMLAttributes<HTMLAudioElement>, 'src'> {
  src: string | null | undefined;
}

export function SignedAudio({ src, className, controls = true, ...rest }: AudioProps) {
  const resolved = useAssetUrl(src);
  if (!resolved) return <div className={cn('h-10 bg-muted rounded-lg', className)} aria-label="loading" />;
  return <audio src={resolved} controls={controls} className={cn('w-full', className)} {...rest} />;
}
