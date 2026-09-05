/**
 * CollapsibleSection — a collapsed section must announce itself
 * (docs/visual-hierarchy-proposal.md §3).
 *
 *   ▸  ATTACHMENTS · 13 · 2 added today
 *
 * - count pill always shown, even at 0 ("None yet", never blank)
 * - one-line summary of the newest / most important item while collapsed
 * - a --warning dot when it holds something needing attention
 * - collapsed state persists per user per section (localStorage key)
 * - NEVER auto-collapses when it holds an error or an unsaved edit
 */
import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CollapsibleSectionProps {
  label: string;
  count?: number | null;
  /** Shown next to the label while collapsed. */
  summary?: React.ReactNode;
  /** Renders a --warning dot; also forces the section open. */
  attention?: boolean;
  /** An error or unsaved edit inside — forces open and blocks collapsing. */
  locked?: boolean;
  /** Persistence key; defaults to the label. */
  storageKey?: string;
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}

function readStored(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(`section-open:${key}`);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

export function CollapsibleSection({
  label,
  count,
  summary,
  attention,
  locked,
  storageKey,
  defaultOpen = true,
  className,
  children,
}: CollapsibleSectionProps) {
  const key = storageKey ?? label;
  const [open, setOpen] = React.useState(defaultOpen);

  // Read persisted state after mount so SSR and hydration agree.
  React.useEffect(() => {
    setOpen(readStored(key, defaultOpen));
  }, [key, defaultOpen]);

  const effectiveOpen = open || !!locked;

  const toggle = () => {
    if (locked) return;
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(`section-open:${key}`, next ? '1' : '0');
    } catch {
      /* storage unavailable — state is session-only */
    }
  };

  return (
    <section className={cn('border-t border-border', className)}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={effectiveOpen}
        title={locked ? 'Stays open — it contains something unresolved' : undefined}
        className="flex min-h-11 w-full items-center gap-2 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          className={cn(
            'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
            effectiveOpen && 'rotate-90',
            locked && 'opacity-50',
          )}
          aria-hidden
        />
        <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          {count === null || count === undefined ? '—' : count === 0 ? 'None yet' : count}
        </span>
        {attention && (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" aria-label="Needs attention" />
        )}
        {!effectiveOpen && summary && (
          <span className="min-w-0 truncate text-[11px] text-muted-foreground">· {summary}</span>
        )}
      </button>
      {effectiveOpen && <div className="pb-3">{children}</div>}
    </section>
  );
}

export default CollapsibleSection;
