/**
 * Living UI — soft glow halo for cards needing attention.
 * Wrap any block; uses semantic tokens.
 */
import { forwardRef, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type GlowLevel = 'none' | 'info' | 'warning' | 'critical';

const glow: Record<GlowLevel, string> = {
  none: '',
  info: 'shadow-[0_0_0_1px_hsl(var(--primary)/0.35),0_0_24px_-4px_hsl(var(--primary)/0.45)]',
  warning: 'shadow-[0_0_0_1px_hsl(var(--accent)/0.4),0_0_24px_-4px_hsl(var(--accent)/0.55)]',
  critical: 'shadow-[0_0_0_1px_hsl(var(--destructive)/0.5),0_0_28px_-4px_hsl(var(--destructive)/0.6)] animate-pulse',
};

export const StatusGlow = forwardRef<HTMLDivElement, { level?: GlowLevel; className?: string; children: ReactNode }>(
  function StatusGlow({ level = 'none', className, children }, ref) {
    return <div ref={ref} className={cn('rounded-lg transition-shadow', glow[level], className)}>{children}</div>;
  },
);
