/**
 * WidgetProjection — floating, dismissible card that "projects" the right
 * generative widget for a classified intent. Renders nothing when intent is null.
 * No URL change; closing dissolves the widget back into the hub.
 *
 * Wrapped in ErrorBoundary so a single broken widget never blanks the hub.
 */
import { Suspense } from 'react';
import { X, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useNavigate } from '@/lib/router-compat';
import { INTENT_WIDGETS, INTENT_ROUTES, hasWidget } from '@/lib/intent-registry';
import { ErrorBoundary } from '@/components/ErrorBoundary';

interface Props {
  intent: string | null;
  entities?: Record<string, unknown>;
  confidence?: number;
  onClose: () => void;
}

export function WidgetProjection({ intent, entities, confidence, onClose }: Props) {
  const navigate = useNavigate();
  if (!intent) return null;

  const Widget = hasWidget(intent) ? INTENT_WIDGETS[intent] : null;
  const fullRoute = INTENT_ROUTES[intent];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none">
      <Card
        className="pointer-events-auto w-full max-w-3xl max-h-[80vh] overflow-auto shadow-2xl border-primary/20 animate-scale-in bg-card/95 backdrop-blur-xl"
        role="dialog"
        aria-label={`Projected widget: ${intent}`}
      >
        <div className="flex items-center justify-between border-b px-4 py-2">
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="font-mono text-xs">{intent}</Badge>
            {typeof confidence === 'number' && (
              <Badge variant="outline" className="text-xs">{Math.round(confidence * 100)}%</Badge>
            )}
          </div>
          <div className="flex items-center gap-1">
            {fullRoute && (
              <Button variant="ghost" size="sm" onClick={() => { navigate(fullRoute); onClose(); }}>
                <ExternalLink className="h-3.5 w-3.5 mr-1" /> Open full module
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close widget">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="p-4">
          {Widget ? (
            <ErrorBoundary>
              <Suspense fallback={<div className="h-32 rounded bg-muted animate-pulse" />}>
                <Widget entities={entities} onDone={onClose} />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <div className="text-sm text-muted-foreground">
              No projectable widget for <code>{intent}</code>.
              {fullRoute && ' Use "Open full module" to continue in the classic view.'}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
