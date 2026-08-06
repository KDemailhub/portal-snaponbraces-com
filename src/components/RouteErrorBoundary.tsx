/**
 * RouteErrorBoundary — inline (non-fullscreen) fallback for route segments.
 *
 * Use this around lazy-loaded route bodies so a single screen failure
 * doesn't blank the whole app shell (sidebar, bottom nav, header stay
 * mounted). Pairs with the app-level <ErrorBoundary> in App.tsx, which
 * remains the last-resort fullscreen catch.
 *
 * Adoption is opt-in: wrap heavy/risky routes (PatientDetail, PlanEditor,
 * WorkOrderDetail, JourneyView, Production, Billing, Analytics) inside
 * App.tsx as needed.
 */
import React, { Component, ErrorInfo, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle, RotateCcw, Inbox as InboxIcon } from 'lucide-react';

interface Props { children: ReactNode; label?: string }
interface State { hasError: boolean; error?: Error }

export class RouteErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[RouteErrorBoundary]', this.props.label || 'route', error);
    console.error(info.componentStack);
  }

  reset = () => this.setState({ hasError: false, error: undefined });

  override render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-md mx-auto text-center space-y-4 border rounded-lg bg-card p-6">
          <div className="mx-auto w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5 text-destructive" />
          </div>
          <h2 className="text-base font-semibold">This screen hit an error</h2>
          <p className="text-xs text-muted-foreground break-words">
            {this.state.error?.message || 'Something unexpected happened on this page.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={this.reset} className="gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" /> Try again
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5"
              onClick={() => {
                const subj = encodeURIComponent(`Screen error · ${this.props.label || 'route'}`);
                const body = encodeURIComponent(this.state.error?.stack || this.state.error?.message || '');
                window.location.href = `/inbox?view=actions&report=${subj}&detail=${body}`;
              }}
            >
              <InboxIcon className="w-3.5 h-3.5" /> Report
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

export default RouteErrorBoundary;
