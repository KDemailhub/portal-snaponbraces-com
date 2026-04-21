/**
 * Living UI — animated ring conveying urgency. Semantic tokens only.
 * Use for overdue tasks, urgent findings, etc.
 */
import { forwardRef } from 'react';
import { cn } from '@/lib/utils';

export type PulseSeverity = 'info' | 'warning' | 'critical';

const styles: Record<PulseSeverity, string> = {
  info: 'bg-primary/70 ring-primary/40',
  warning: 'bg-accent ring-accent/40',
  critical: 'bg-destructive ring-destructive/40',
};

interface Props {
  severity?: PulseSeverity;
  size?: 'sm' | 'md';
  className?: string;
  label?: string;
}

export const PulseIndicator = forwardRef<HTMLSpanElement, Props>(function PulseIndicator(
  { severity = 'info', size = 'sm', className, label },
  ref,
) {
  const dot = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5';
  return (
    <span ref={ref} className={cn('relative inline-flex items-center gap-2', className)} aria-label={label}>
      <span className={cn('relative inline-flex', dot)}>
        <span className={cn('absolute inline-flex h-full w-full rounded-full opacity-60 animate-ping', styles[severity])} />
        <span className={cn('relative inline-flex rounded-full ring-2', dot, styles[severity])} />
      </span>
      {label && <span className="text-xs text-muted-foreground">{label}</span>}
    </span>
  );
});
