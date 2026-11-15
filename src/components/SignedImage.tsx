/**
 * <SignedImage /> — drop-in <img> replacement that resolves a private
 * case-files path or legacy public URL into a fresh signed URL.
 *
 * Pass either a storage path (`userId/planId/foo.jpg`) or any URL string.
 * External URLs and already-signed URLs pass through unchanged.
 */
import { ImgHTMLAttributes, useEffect, useState } from 'react';
import { useResolvedAssetUrl, useAssetUrl } from '@/hooks/useAssetUrl';
import { cn } from '@/lib/utils';
import { FileWarning } from 'lucide-react';

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string | null | undefined;
  fallback?: string;
}

export function SignedImage({ src, fallback, className, alt = '', loading = 'lazy', ...rest }: Props) {
  const { url, loading: resolving } = useResolvedAssetUrl(src);
  const [errored, setErrored] = useState(false);
  useEffect(() => { setErrored(false); }, [src]);
  if (resolving && !fallback) {
    return <div className={cn('bg-muted animate-pulse', className)} aria-label={alt} />;
  }
  if ((!url && !fallback) || errored) {
    // Storage object is missing OR access was denied — render a clear placeholder
    // instead of a blank gray box so users understand the file is unavailable.
    return (
      <div className={cn('bg-muted/40 flex flex-col items-center justify-center text-muted-foreground text-[10px] gap-1 p-2', className)} aria-label={alt} title="File unavailable">
        <FileWarning className="w-4 h-4 opacity-60" />
        <span className="opacity-70">Unavailable</span>
      </div>
    );
  }
  return <img src={url || fallback} alt={alt} className={className} loading={loading} onError={() => setErrored(true)} {...rest} />;
}

/** Anchor variant — opens the asset in a new tab via a signed URL. */
export function SignedLink({
  href,
  children,
  className,
  ...rest
}: { href: string | null | undefined } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const resolved = useAssetUrl(href);
  if (!resolved) {
    return (
      <span className={cn('text-muted-foreground italic', className)} {...(rest as any)}>
        {children}
      </span>
    );
  }
  return (
    <a href={resolved} target="_blank" rel="noreferrer" className={className} {...rest}>
      {children}
    </a>
  );
}
