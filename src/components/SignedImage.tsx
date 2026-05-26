/**
 * <SignedImage /> — drop-in <img> replacement that resolves a private
 * case-files path or legacy public URL into a fresh signed URL.
 *
 * Pass either a storage path (`userId/planId/foo.jpg`) or any URL string.
 * External URLs and already-signed URLs pass through unchanged.
 */
import { ImgHTMLAttributes } from 'react';
import { useResolvedAssetUrl, useAssetUrl } from '@/hooks/useAssetUrl';
import { cn } from '@/lib/utils';

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string | null | undefined;
  fallback?: string;
}

export function SignedImage({ src, fallback, className, alt = '', loading = 'lazy', ...rest }: Props) {
  const { url, loading: resolving } = useResolvedAssetUrl(src);
  if (resolving && !fallback) {
    return <div className={cn('bg-muted animate-pulse', className)} aria-label={alt} />;
  }
  if (!url && !fallback) {
    return <div className={cn('bg-muted', className)} aria-label={alt} />;
  }
  return <img src={url || fallback} alt={alt} className={className} loading={loading} {...rest} />;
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
