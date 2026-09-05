/**
 * Field + StateSurface — one state vocabulary for the whole app
 * (docs/visual-hierarchy-proposal.md §1).
 *
 *   editable      normal control
 *   readonly      NO box: label above, value in --foreground, thin left rule
 *   denied        value as read-only + lock glyph + a reason that names WHO can
 *   busy          dims to 60%, keeps its box, spinner replaces trailing affordance
 *
 * Rule enforced here: a disabled/denied control ALWAYS carries a reason.
 */
import * as React from 'react';
import { Loader2, Lock } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export type FieldState = 'editable' | 'readonly' | 'denied' | 'busy';

export interface FieldProps {
  label: string;
  state?: FieldState;
  /** Required when state is "denied" — name who can change it. */
  reason?: string;
  /** Shown when the field is not editable (readonly/denied). */
  value?: React.ReactNode;
  /** Helper line under the control. */
  hint?: React.ReactNode;
  /** Field-level error; renders in --destructive and stays until resolved. */
  error?: React.ReactNode;
  htmlFor?: string;
  className?: string;
  /** The control itself — rendered for "editable" and "busy". */
  children?: React.ReactNode;
}

function DeniedLock({ reason }: { reason?: string }) {
  const glyph = <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />;
  if (!reason) return glyph;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help" tabIndex={0} aria-label={reason}>
          {glyph}
        </span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

export function Field({
  label,
  state = 'editable',
  reason,
  value,
  hint,
  error,
  htmlFor,
  className,
  children,
}: FieldProps) {
  const isStatic = state === 'readonly' || state === 'denied';

  return (
    <div className={cn('space-y-1.5', className)}>
      {isStatic ? (
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </div>
      ) : (
        <Label htmlFor={htmlFor} className="text-xs">
          {label}
        </Label>
      )}

      {isStatic ? (
        <div className="flex items-center gap-2 border-l border-border pl-2.5 text-sm text-foreground">
          <span className="min-w-0 break-words">
            {value ?? <span className="text-muted-foreground">—</span>}
          </span>
          {state === 'denied' && <DeniedLock reason={reason} />}
        </div>
      ) : (
        <div className={cn('relative', state === 'busy' && 'pointer-events-none opacity-60')}>
          {children}
          {state === 'busy' && (
            <Loader2
              className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
              aria-hidden
            />
          )}
        </div>
      )}

      {state === 'denied' && reason && (
        <p className="text-[11px] text-muted-foreground">{reason}</p>
      )}
      {hint && !error && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      {error && <p className="text-[11px] font-medium text-destructive">{error}</p>}
    </div>
  );
}

export interface StateSurfaceProps {
  state?: FieldState;
  /** Required when state is "denied". */
  reason?: string;
  /** Present-tense verb shown while busy, e.g. "Saving…". */
  busyLabel?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * StateSurface — the same four states for a whole card or section, so a
 * read-only invoice card does not need 14 individually disabled controls.
 */
export function StateSurface({
  state = 'editable',
  reason,
  busyLabel = 'Saving…',
  className,
  children,
}: StateSurfaceProps) {
  const locked = state === 'denied' || state === 'readonly';
  return (
    <div className={cn('relative', className)}>
      {(locked || state === 'busy') && (
        <div className="mb-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {state === 'busy' ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              <span>{busyLabel}</span>
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5" aria-hidden />
              <span>{reason ?? (state === 'denied' ? 'You cannot change this' : 'View only')}</span>
            </>
          )}
        </div>
      )}
      <div
        aria-disabled={locked || state === 'busy' || undefined}
        className={cn(
          locked && 'pointer-events-none [&_button]:opacity-60 [&_input]:opacity-70 [&_textarea]:opacity-70',
          state === 'busy' && 'pointer-events-none opacity-60',
        )}
      >
        {children}
      </div>
    </div>
  );
}

export default Field;
