/**
 * <SignedImage /> — drop-in <img> replacement that resolves a private
 * case-files path or legacy public URL into a fresh signed URL.
 *
 * Pass either a storage path (`userId/planId/foo.jpg`) or any URL string.
 * External URLs and already-signed URLs pass through unchanged.
 */
import { ImgHTMLAttributes } from 'react';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { cn } from '@/lib/utils';

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string | null | undefined;
  fallback?: string;
}

export function SignedImage({ src, fallback, className, alt = '', ...rest }: Props) {
  const resolved = useAssetUrl(src);
  if (!resolved && !fallback) {
    return <div className={cn('bg-muted', className)} aria-label={alt} />;
  }
  return <img src={resolved || fallback} alt={alt} className={className} {...rest} />;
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
