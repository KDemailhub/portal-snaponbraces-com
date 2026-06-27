/**
 * EntityAvatar — square/round tile that shows a project (patient) or
 * case-request thumbnail. Falls back to deterministic-color initials
 * derived from the entity id when no media is available.
 */
import { cn } from '@/lib/utils';
import { useEntityThumbnail } from '@/lib/thumbnail-resolver';
import { SignedImage } from '@/components/SignedImage';

interface Props {
  patientId?: string | null;
  name?: string | null;
  /** Pre-resolved thumbnail url (skips the query). Useful for parent batch-fetch. */
  url?: string | null;
  size?: number;          // px
  shape?: 'square' | 'circle';
  className?: string;
}

const PALETTE = [
  'bg-rose-500', 'bg-pink-500', 'bg-fuchsia-500', 'bg-purple-500',
  'bg-violet-500', 'bg-indigo-500', 'bg-blue-500', 'bg-sky-500',
  'bg-cyan-500', 'bg-teal-500', 'bg-emerald-500', 'bg-green-500',
  'bg-lime-600', 'bg-amber-600', 'bg-orange-500', 'bg-red-500',
];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function initialsOf(name?: string | null, fallback?: string | null): string {
  const src = (name || '').trim();
  if (src) {
    const parts = src.split(/\s+/).slice(0, 2);
    return parts.map(p => p[0]?.toUpperCase() || '').join('') || '?';
  }
  if (fallback) return fallback.slice(0, 2).toUpperCase();
  return '?';
}

export function EntityAvatar({ patientId, name, url: urlProp, size = 40, shape = 'square', className }: Props) {
  // Only fetch when no preloaded url was passed.
  const { url: fetched } = useEntityThumbnail(urlProp === undefined ? patientId : null);
  const url = urlProp !== undefined ? urlProp : fetched;
  const radius = shape === 'circle' ? 'rounded-full' : 'rounded-md';
  const initials = initialsOf(name, patientId);
  const colorIdx = hash(patientId || name || 'x') % PALETTE.length;

  if (url) {
    return (
      <div
        className={cn('overflow-hidden bg-muted shrink-0', radius, className)}
        style={{ width: size, height: size }}
      >
        <SignedImage src={url} alt={name || 'Project thumbnail'} className="w-full h-full object-cover" />
      </div>
    );
  }
  return (
    <div
      className={cn(
        'flex items-center justify-center text-white font-semibold shrink-0 select-none',
        radius,
        PALETTE[colorIdx],
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.floor(size * 0.38)) }}
      title={name || ''}
    >
      {initials}
    </div>
  );
}

export default EntityAvatar;