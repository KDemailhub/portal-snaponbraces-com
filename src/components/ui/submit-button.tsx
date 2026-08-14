/**
 * SubmitButton — the ONE button every mutating action uses.
 *
 * The visible half of `useSubmitGuard`. A silent guard that swallows the second
 * click still leaves someone staring at an unchanged screen, so this component
 * makes the guard legible:
 *   - disabled the instant the action starts, until it resolves (success OR failure)
 *   - spinner inside the button, beside a present-tense label ("Recording…")
 *   - pressed/engaged styling held for the duration
 *   - pointer-events off while busy, so a rapid double-click cannot even land
 *   - `stage` shows what a long action is doing right now
 *
 * Usage:
 *   const { busy, stage, run } = useSubmitGuard();
 *   <SubmitButton busy={busy} stage={stage} onClick={() => run(async (setStage) => {...})}>
 *     Record Payment
 *   </SubmitButton>
 */
import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const GERUND: Record<string, string> = {
  record: 'Recording', submit: 'Submitting', approve: 'Approving', reject: 'Rejecting',
  save: 'Saving', create: 'Creating', update: 'Updating', send: 'Sending',
  confirm: 'Confirming', dispatch: 'Dispatching', move: 'Moving', import: 'Importing',
  provision: 'Provisioning', delete: 'Deleting', remove: 'Removing', add: 'Adding',
  restock: 'Restocking', issue: 'Issuing', generate: 'Generating', apply: 'Applying',
  attach: 'Attaching', finalize: 'Finalizing', convert: 'Converting', invite: 'Inviting',
  hold: 'Holding', cancel: 'Cancelling', pause: 'Pausing', resume: 'Resuming',
  sign: 'Signing', pay: 'Paying', post: 'Posting', assign: 'Assigning',
};

function toPresentTense(label: string): string {
  const words = label.trim().split(/\s+/);
  const key = words[0]?.toLowerCase().replace(/[^a-z]/g, '');
  const g = key ? GERUND[key] : undefined;
  if (!g) return 'Working…';
  const rest = words.slice(1).join(' ');
  return `${g}${rest ? ` ${rest}` : ''}…`;
}

function labelText(children: React.ReactNode): string | null {
  if (typeof children === 'string') return children;
  if (typeof children === 'number') return String(children);
  if (Array.isArray(children)) {
    const parts = children.filter(c => typeof c === 'string' || typeof c === 'number');
    return parts.length ? parts.join(' ') : null;
  }
  return null;
}

export interface SubmitButtonProps extends React.ComponentProps<typeof Button> {
  /** `busy` from useSubmitGuard(). */
  busy?: boolean;
  /** `stage` from useSubmitGuard() — shown instead of the generic busy label. */
  stage?: string | null;
  /** Override the auto present-tense label. */
  busyLabel?: string;
}

export const SubmitButton = React.forwardRef<HTMLButtonElement, SubmitButtonProps>(
  ({ busy = false, stage = null, busyLabel, className, children, disabled, ...rest }, ref) => {
    const idle = labelText(children);
    const busyText = stage || busyLabel || (idle ? toPresentTense(idle) : 'Working…');
    return (
      <Button
        ref={ref}
        {...rest}
        aria-busy={busy}
        aria-live="polite"
        disabled={disabled || busy}
        className={cn(
          'transition-all',
          busy && 'pointer-events-none scale-[0.98] opacity-90 ring-2 ring-ring/40 shadow-inner',
          className,
        )}
      >
        {busy ? (
          <span className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
            <span className="truncate">{busyText}</span>
          </span>
        ) : children}
      </Button>
    );
  },
);
SubmitButton.displayName = 'SubmitButton';

export default SubmitButton;
