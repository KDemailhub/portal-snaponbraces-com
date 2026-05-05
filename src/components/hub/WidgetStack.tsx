/**
 * WidgetStack — multi-card projection layer for the Conversational Hub.
 *
 * Replaces the single-card WidgetProjection. Holds a list of "open" intents
 * as cards the user can keep on screen at once: pin a Patient, open an
 * invoice draft, log a finding — all simultaneously.
 *
 * - Desktop: horizontal row of overlapping cards (max 3) at bottom-right.
 * - Mobile: one card at a time, swipe / X to dismiss.
 * - Pin (📌): keeps the card after intent changes; persists in sessionStorage.
 * - X: closes one card.
 * - Each card runs in its own ErrorBoundary so a broken widget can't kill the hub.
 */
import { Suspense, useCallback, useEffect, useState, forwardRef } from 'react';
import { X, ExternalLink, Pin, PinOff, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useNavigate } from 'react-router-dom';
import { INTENT_WIDGETS, INTENT_ROUTES, hasWidget } from '@/lib/intent-registry';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { cn } from '@/lib/utils';

export interface StackCard {
  id: string;             // unique per card
  intent: string;
  entities?: Record<string, unknown>;
  confidence?: number;
  pinned?: boolean;
}

interface Props {
  cards: StackCard[];
  onClose: (id: string) => void;
  onTogglePin: (id: string) => void;
  onFocus?: (id: string) => void;
  /** Optional max simultaneous cards — defaults to 3 desktop, 1 mobile */
  maxDesktop?: number;
}

const isMobile = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;

export const WidgetStack = forwardRef<HTMLDivElement, Props>(function WidgetStack(
  { cards, onClose, onTogglePin, onFocus, maxDesktop = 3 },
  ref,
) {
  const navigate = useNavigate();
  const [mobile, setMobile] = useState(isMobile());
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setMobile(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Keep activeIdx in range as cards mutate
  useEffect(() => {
    if (activeIdx >= cards.length) setActiveIdx(Math.max(0, cards.length - 1));
  }, [cards.length, activeIdx]);

  if (cards.length === 0) return null;

  const visible = mobile ? cards.slice(activeIdx, activeIdx + 1) : cards.slice(-maxDesktop);

  return (
    <div
      ref={ref}
      className={cn(
        'fixed z-40 pointer-events-none',
        mobile
          ? 'inset-x-2 bottom-20 top-20 flex flex-col'
          : 'right-4 bottom-4 left-auto top-auto flex flex-row-reverse items-end gap-3 max-w-[min(96vw,1100px)]',
      )}
      aria-label="Open intent cards"
    >
      {visible.map((card, i) => {
        const Widget = hasWidget(card.intent) ? INTENT_WIDGETS[card.intent] : null;
        const fullRoute = INTENT_ROUTES[card.intent];
        const isFront = i === visible.length - 1;
        return (
          <Card
            key={card.id}
            role="dialog"
            aria-label={`${card.intent} card`}
            onClick={() => onFocus?.(card.id)}
            className={cn(
              'pointer-events-auto bg-card/95 backdrop-blur-xl border-primary/20 shadow-2xl overflow-hidden flex flex-col',
              mobile
                ? 'flex-1 w-full max-h-full animate-scale-in'
                : 'w-[420px] max-h-[70vh] animate-scale-in transition-all',
              !mobile && !isFront && 'opacity-80 scale-[0.97] hover:opacity-100 hover:scale-100',
            )}
          >
            <div className="flex items-center justify-between border-b px-3 py-2 bg-muted/30">
              <div className="flex items-center gap-2 min-w-0">
                <Badge variant="secondary" className="font-mono text-[10px] uppercase">{card.intent}</Badge>
                {typeof card.confidence === 'number' && card.confidence < 1 && (
                  <Badge variant="outline" className="text-[10px]">{Math.round(card.confidence * 100)}%</Badge>
                )}
                {card.pinned && <Pin className="h-3 w-3 text-primary" />}
              </div>
              <div className="flex items-center gap-0.5">
                <Button
                  variant="ghost" size="icon" className="h-7 w-7"
                  onClick={(e) => { e.stopPropagation(); onTogglePin(card.id); }}
                  aria-label={card.pinned ? 'Unpin card' : 'Pin card'}
                  title={card.pinned ? 'Unpin' : 'Pin (keep open)'}
                >
                  {card.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                </Button>
                {fullRoute && (
                  <Button
                    variant="ghost" size="icon" className="h-7 w-7"
                    onClick={(e) => { e.stopPropagation(); navigate(fullRoute); onClose(card.id); }}
                    aria-label="Open full module"
                    title="Open full module"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  variant="ghost" size="icon" className="h-7 w-7"
                  onClick={(e) => { e.stopPropagation(); onClose(card.id); }}
                  aria-label="Close card"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="p-3 overflow-auto">
              {Widget ? (
                <ErrorBoundary>
                  <Suspense fallback={<div className="h-32 rounded bg-muted animate-pulse" />}>
                    <Widget entities={card.entities} onDone={() => onClose(card.id)} />
                  </Suspense>
                </ErrorBoundary>
              ) : (
                <div className="text-sm text-muted-foreground">
                  No projectable widget for <code>{card.intent}</code>.
                  {fullRoute && ' Use Open full module above.'}
                </div>
              )}
            </div>
          </Card>
        );
      })}

      {/* Mobile pager + multi-card indicator */}
      {mobile && cards.length > 1 && (
        <div className="pointer-events-auto self-center mt-2 flex items-center gap-2 rounded-full bg-card/90 backdrop-blur border px-3 py-1.5 text-xs">
          <Layers className="h-3.5 w-3.5" />
          <Button variant="ghost" size="sm" className="h-6 px-2" onClick={() => setActiveIdx((i) => Math.max(0, i - 1))} disabled={activeIdx === 0}>‹</Button>
          <span>{activeIdx + 1} / {cards.length}</span>
          <Button variant="ghost" size="sm" className="h-6 px-2" onClick={() => setActiveIdx((i) => Math.min(cards.length - 1, i + 1))} disabled={activeIdx >= cards.length - 1}>›</Button>
        </div>
      )}

      {/* Desktop overflow indicator */}
      {!mobile && cards.length > maxDesktop && (
        <div className="pointer-events-auto self-end mb-2 rounded-full bg-card/90 backdrop-blur border px-2.5 py-1 text-[11px] text-muted-foreground flex items-center gap-1">
          <Layers className="h-3 w-3" /> +{cards.length - maxDesktop} more
        </div>
      )}
    </div>
  );
});
