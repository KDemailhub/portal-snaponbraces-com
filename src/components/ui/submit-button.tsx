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
import { Loader2, Lock, SignalLow } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useImpersonation } from '@/hooks/useImpersonation';
import { useConnectionState } from '@/hooks/useConnectionStatus';
import { beginBusy, endBusy } from '@/lib/busy-signal';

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
  /**
   * NOT PERMITTED is a different state from BUSY and must never look the same.
   * Busy = "this is happening, wait." Not permitted = "this will never happen
   * for you, here is why." Renders a lock icon plus a reason on hover/focus.
   */
  notPermitted?: boolean;
  /** Why the action is unavailable — always supply one when notPermitted. */
  notPermittedReason?: string;
}

export const SubmitButton = React.forwardRef<HTMLButtonElement, SubmitButtonProps>(
  ({ busy = false, stage = null, busyLabel, notPermitted = false, notPermittedReason, className, children, disabled, onClick, ...rest }, ref) => {
    // A read-only view-as session must not be able to write anything. This is the
    // one place every mutating action already routes through, so the refusal
    // lives here rather than in 24 call sites.
    const { readOnly, impersonatedUserName } = useImpersonation();
    const blockedByViewAs = readOnly && !notPermitted;
    if (blockedByViewAs) {
      notPermitted = true;
      notPermittedReason = `Read-only while viewing as ${impersonatedUserName ?? 'another user'} — use "Allow writes" in the banner first.`;
    }

    // Offline refusal. There is NO outbox yet (Tier C step 1 caches the app
    // shell only), so a mutating click offline would silently fail — refuse it
    // with a plain reason instead.
    // COPY NOTE: when the Tier A outbox lands (docs/local-first.md §7 step 4)
    // this sentence becomes false and MUST be re-worded to "saved on this
    // device and sent when you reconnect".
    const connection = useConnectionState();
    if (connection === 'offline' && !notPermitted) {
      notPermitted = true;
      notPermittedReason = "You're offline — this change can't be saved until you're back online.";
    }
    // DEGRADED is not a refusal (Tier C step 3). The last real request did not
    // complete in time, which is not the same as no network, so the action stays
    // available and is warned about instead. The in-flight wait is capped by
    // useSubmitGuard's hard timeout, so this can never spin forever.
    const degraded = connection === 'degraded' && !notPermitted;
    const degradedReason = 'Connection is slow — this may not save. We stop waiting after 25 seconds and tell you.';

    const idle = labelText(children);
    const busyText = stage || busyLabel || (idle ? toPresentTense(idle) : 'Working…');

    // Self-guard: when the handler returns a promise and no external `busy` is
    // supplied, the button owns its own in-flight state. One click, always.
    const [selfBusy, setSelfBusy] = React.useState(false);
    const isBusy = busy || selfBusy;
    const handleClick = React.useCallback(
      (e: React.MouseEvent<HTMLButtonElement>) => {
        if (isBusy || notPermitted) return;
        const r = onClick?.(e) as unknown;
        if (r && typeof (r as Promise<unknown>).then === 'function') {
          setSelfBusy(true);
          beginBusy();
          void (r as Promise<unknown>).finally(() => { setSelfBusy(false); endBusy(); });
        }
      },
      [isBusy, notPermitted, onClick],
    );

    if (notPermitted) {
      const btn = (
        <Button
          ref={ref}
          {...rest}
          type="button"
          aria-disabled
          disabled
          className={cn('cursor-not-allowed opacity-60', className)}
        >
          <span className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{children}</span>
          </span>
        </Button>
      );
      if (!notPermittedReason) return btn;
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            {/* span keeps the tooltip reachable on a disabled button */}
            <span className="inline-flex">{btn}</span>
          </TooltipTrigger>
          <TooltipContent>{notPermittedReason}</TooltipContent>
        </Tooltip>
      );
    }

    const button = (
      <Button
        ref={ref}
        {...rest}
        aria-busy={isBusy}
        aria-live="polite"
        onClick={handleClick}
        disabled={disabled || isBusy}
        className={cn(
          'transition-all',
          degraded && !isBusy && 'ring-1 ring-amber-500/60',
          isBusy && 'pointer-events-none scale-[0.98] opacity-90 ring-2 ring-ring/40 shadow-inner',
          className,
        )}
      >
        {isBusy ? (
          <span className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
            <span className="truncate">{busyText}</span>
          </span>
        ) : (
          <span className="flex items-center gap-2">
            {degraded && <SignalLow className="h-3.5 w-3.5 shrink-0" aria-hidden />}
            <span className="truncate">{children}</span>
          </span>
        )}
      </Button>
    );

    if (!degraded) return button;
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex" title={degradedReason}>{button}</span>
        </TooltipTrigger>
        <TooltipContent>{degradedReason}</TooltipContent>
      </Tooltip>
    );
  },
);
SubmitButton.displayName = 'SubmitButton';

export default SubmitButton;
