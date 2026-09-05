/**
 * Notice — the one way an inline message is rendered (docs/visual-hierarchy-proposal.md §4).
 *
 * Four tones, visually distinct, always next to the thing they are about.
 * Toasts stay for confirmations of completed actions only; a RULE is never a toast.
 */
import * as React from 'react';
import { Info, Lightbulb, AlertTriangle, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export type NoticeTone = 'info' | 'instruction' | 'warning' | 'error';

const TONE: Record<NoticeTone, { wrap: string; icon: React.ElementType; iconClass: string }> = {
  info: {
    wrap: 'bg-muted text-muted-foreground border-border',
    icon: Info,
    iconClass: 'text-muted-foreground',
  },
  instruction: {
    wrap: 'bg-info/10 text-foreground border-info/30 border-l-2 border-l-info',
    icon: Lightbulb,
    iconClass: 'text-info',
  },
  warning: {
    wrap: 'bg-warning/10 text-foreground border-warning/30 border-l-2 border-l-warning',
    icon: AlertTriangle,
    iconClass: 'text-warning',
  },
  error: {
    wrap: 'bg-destructive/10 text-foreground border-destructive/30 border-l-2 border-l-destructive',
    icon: XCircle,
    iconClass: 'text-destructive',
  },
};

export interface NoticeProps {
  tone?: NoticeTone;
  /** Optional short lead, e.g. "Step 2" or "Cannot submit". */
  title?: string;
  /** Trailing action (a link or a button) — every message ends with an action or a named who. */
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function Notice({ tone = 'info', title, action, className, children }: NoticeProps) {
  const t = TONE[tone];
  const Icon = t.icon;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'note'}
      className={cn(
        'flex items-start gap-2 rounded-md border px-3 py-2 text-[13px] leading-snug',
        t.wrap,
        className,
      )}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', t.iconClass)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <div className="font-medium text-foreground">{title}</div>}
        <div className="min-w-0">{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export default Notice;
