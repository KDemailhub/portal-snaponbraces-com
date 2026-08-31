/**
 * EntityAvatar — one visual identity chip for any party in the system
 * (clinic / lab / doctor / company / vendor / organisation / Circle).
 *
 * Shows the thumbnail when one is set, otherwise deterministic initials on a
 * stable colour derived from the name, so lists stay scannable without images.
 */
import { useAssetUrl } from '@/hooks/useAssetUrl';
interface Props {
  name: string;
  url?: string | null;
  /** Tailwind size class pair, defaults to a compact 28px square. */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES: Record<NonNullable<Props['size']>, string> = {
  sm: 'h-6 w-6 text-[9px]',
  md: 'h-7 w-7 text-[10px]',
  lg: 'h-10 w-10 text-xs',
};

const TONES = [
  'bg-primary/15 text-primary',
  'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  'bg-violet-500/15 text-violet-600 dark:text-violet-400',
  'bg-rose-500/15 text-rose-600 dark:text-rose-400',
];

export function initialsOf(name: string): string {
  const parts = (name || '?')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function toneOf(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) % 9973;
  return TONES[h % TONES.length];
}

export default function EntityAvatar({ name, url, size = 'md', className = '' }: Props) {
  const box = `${SIZES[size]} shrink-0 rounded-md overflow-hidden`;
  // Thumbnails may be stored as private-bucket paths; sign before rendering.
  const signed = useAssetUrl(url ?? null);
  if (url && signed) {
    return (
      <img
        src={signed}
        alt={name}
        loading="lazy"
        className={`${box} object-cover ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden
      title={name}
      className={`${box} ${toneOf(name)} flex items-center justify-center font-semibold ${className}`}
    >
      {initialsOf(name)}
    </span>
  );
}
