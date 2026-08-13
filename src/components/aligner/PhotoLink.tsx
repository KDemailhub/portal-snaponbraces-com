/**
 * PhotoLink — renders a link to a patient-submitted photo. The
 * `patient-portal-photos` bucket is private, so the stored value is a storage
 * path (or a legacy public URL) and must be resolved into a signed URL before
 * it can be opened.
 */
import { useAssetUrl } from '@/hooks/useAssetUrl';

export default function PhotoLink({ value, className }: { value: string | null | undefined; className?: string }) {
  const url = useAssetUrl(value, 600);
  if (!value) return null;
  if (!url) return <span className={className ?? 'text-xs text-muted-foreground'}>photo…</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className ?? 'text-xs underline'}>
      photo
    </a>
  );
}