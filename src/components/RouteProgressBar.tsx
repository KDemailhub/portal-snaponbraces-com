/**
 * RouteProgressBar — the navigation half of the same promise SubmitButton makes:
 * while something is happening, the screen says so.
 *
 * Buttons already show their own in-flight state. Navigation did not: clicking a
 * sidebar link that loads data left the old page on screen with no signal, which
 * reads as "my click did nothing". This renders a thin indeterminate bar across
 * the top of the app whenever the router is loading or a transition is pending.
 *
 * Purely presentational — it reads router state and draws. It blocks nothing.
 */
import { useRouterState } from '@tanstack/react-router';

export default function RouteProgressBar() {
  const busy = useRouterState({
    select: (s) => s.status === 'pending' || s.isLoading,
  });

  return (
    <div
      aria-hidden={!busy}
      role="progressbar"
      aria-busy={busy}
      aria-label={busy ? 'Loading page' : undefined}
      className={
        'pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden transition-opacity duration-200 ' +
        (busy ? 'opacity-100' : 'opacity-0')
      }
    >
      <div className="h-full w-1/3 animate-route-progress bg-primary" />
    </div>
  );
}
