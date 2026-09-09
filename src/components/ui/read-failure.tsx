/**
 * ReadFailure — the shared "this list could not be loaded" surface.
 *
 * Why this exists: a failed read that renders as an empty list is a silent
 * lie. On money and clinical screens a wrong zero is more dangerous than a
 * gap, so every read that can fail must show this instead of an empty state.
 *
 * Pair it with `readErrorMessage()` from '@/lib/read-error'.
 */
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  /** What could not be loaded, in the user's words: "invoices", "this job". */
  what: string;
  /** Normalised technical detail; shown small, never as the headline. */
  detail?: string | null;
  onRetry?: () => void;
  className?: string;
}

export function ReadFailure({ what, detail, onRetry, className }: Props) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center text-center py-10 px-6 rounded-lg border border-destructive/40 bg-destructive/5',
        className,
      )}
    >
      <div className="mb-3 rounded-full bg-destructive/10 p-3 text-destructive">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <p className="text-sm font-medium text-destructive">Couldn&apos;t load {what}</p>
      <p className="mt-1 text-xs text-muted-foreground max-w-sm">
        This is not an empty list — something went wrong reading the data. Nothing has been changed.
      </p>
      {detail && <p className="mt-2 text-[11px] text-muted-foreground/80 max-w-sm break-words">{detail}</p>}
      {onRetry && (
        <Button size="sm" variant="outline" className="mt-4 gap-1.5" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </Button>
      )}
    </div>
  );
}

/** Inline variant for badges/strips where a full panel does not fit. */
export function ReadFailureChip({ what, detail, onRetry }: Props) {
  return (
    <button
      type="button"
      onClick={onRetry}
      title={detail ? `${what} could not be loaded: ${detail}` : `${what} could not be loaded`}
      className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] text-destructive"
    >
      <AlertTriangle className="h-3 w-3" /> {what} unavailable{onRetry ? ' — retry' : ''}
    </button>
  );
}
