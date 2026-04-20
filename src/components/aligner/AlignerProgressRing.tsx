/**
 * AlignerProgressRing — pure SVG circular progress for an aligner treatment.
 * Semantic-token colored: primary on-track, warning due-today, destructive overdue.
 * No deps, no animations beyond CSS — cheap to mount many at once.
 */
import { cn } from '@/lib/utils';

export type RingTone = 'primary' | 'warning' | 'destructive' | 'muted';

interface Props {
  current: number;
  total: number;
  size?: number;
  strokeWidth?: number;
  tone?: RingTone;
  label?: string;
  className?: string;
}

const TONE_CLASS: Record<RingTone, string> = {
  primary:     'text-primary',
  warning:     'text-warning',
  destructive: 'text-destructive',
  muted:       'text-muted-foreground',
};

export default function AlignerProgressRing({
  current, total, size = 96, strokeWidth = 8, tone = 'primary', label, className,
}: Props) {
  const pct = total > 0 ? Math.min(100, Math.max(0, (current / total) * 100)) : 0;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className={cn('relative inline-flex items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} stroke="currentColor" strokeWidth={strokeWidth} fill="none" className="text-muted/30" />
        <circle
          cx={size / 2} cy={size / 2} r={radius}
          stroke="currentColor" strokeWidth={strokeWidth} fill="none"
          strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round"
          className={cn('transition-[stroke-dashoffset] duration-500', TONE_CLASS[tone])}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-lg font-semibold leading-none">{current}<span className="text-muted-foreground text-sm">/{total}</span></span>
        {label && <span className="text-[10px] uppercase tracking-wide text-muted-foreground mt-1">{label}</span>}
      </div>
    </div>
  );
}
