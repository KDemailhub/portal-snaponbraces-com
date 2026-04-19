/**
 * CommandHub — the Fluidic Command Hub workspace.
 * State-based: a single page that morphs via the WidgetProjection layer.
 * Falls back to the legacy CommandCenter view when feature flag `command_hub` is off.
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { IntentBar, type ClassifiedIntent } from '@/components/hub/IntentBar';
import { ContextChips } from '@/components/hub/ContextChips';
import { WidgetProjection } from '@/components/hub/WidgetProjection';
import { useRole } from '@/hooks/useRole';
import { useAuth } from '@/hooks/useAuth';
import { isEnabled } from '@/lib/feature-flags';
import { hasWidget, INTENT_ROUTES } from '@/lib/intent-registry';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sparkles, History } from 'lucide-react';
import type { IntentChip } from '@/lib/intent-chips';

const CommandCenter = lazy(() => import('@/pages/CommandCenter'));

interface Recent { utterance: string; intent: string; ts: number }

export default function CommandHub() {
  const { user } = useAuth();
  const { role } = useRole();
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [active, setActive] = useState<ClassifiedIntent | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);

  useEffect(() => { isEnabled('command_hub').then(setEnabled); }, []);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }, []);

  const handleClassified = (result: ClassifiedIntent, utterance: string) => {
    setRecent((prev) => [{ utterance, intent: result.intent, ts: Date.now() }, ...prev].slice(0, 5));

    if (result.conflict_hint) {
      toast.warning(result.conflict_hint, { duration: 6000 });
    }

    if (result.intent === 'unknown' || result.confidence < 0.4) {
      toast.message('Not sure what you meant', { description: 'Try a chip below or rephrase.' });
      return;
    }

    if (hasWidget(result.intent)) {
      setActive(result);
    } else if (INTENT_ROUTES[result.intent]) {
      navigate(INTENT_ROUTES[result.intent]);
    } else {
      toast.message('No projection for this intent yet.');
    }
  };

  const handleChip = (chip: IntentChip) => {
    const utterance = chip.hint ?? chip.label;
    if (hasWidget(chip.key)) {
      setActive({ intent: chip.key, entities: {}, missing_fields: [], confidence: 1, role_context: role ?? undefined });
      setRecent((prev) => [{ utterance, intent: chip.key, ts: Date.now() }, ...prev].slice(0, 5));
    } else if (INTENT_ROUTES[chip.key]) {
      navigate(INTENT_ROUTES[chip.key]);
    }
  };

  // Feature flag off → fall back to the legacy CommandCenter
  if (enabled === false) {
    return (
      <Suspense fallback={<div className="p-6">Loading…</div>}>
        <CommandCenter />
      </Suspense>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-background via-background to-muted/30">
      {/* Ambient gradient blobs (decoration) */}
      <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-primary/10 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-32 -right-32 h-96 w-96 rounded-full bg-accent/10 blur-3xl" aria-hidden />

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col items-center justify-start px-4 pt-16 pb-24 gap-8">
        <header className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5" /> Command Hub
          </div>
          <h1 className="text-3xl md:text-4xl font-semibold">
            {greeting}{user?.email ? `, ${user.email.split('@')[0]}` : ''}.
          </h1>
          <p className="text-sm text-muted-foreground">Speak or type your intent. The workspace will respond.</p>
        </header>

        <IntentBar role={role ?? undefined} onClassified={handleClassified} />

        <ContextChips role={role ?? undefined} onPick={handleChip} />

        {recent.length > 0 && (
          <div className="w-full max-w-2xl">
            <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
              <History className="h-3.5 w-3.5" /> Recent intents
            </div>
            <div className="flex flex-wrap gap-2">
              {recent.map((r, i) => (
                <Button
                  key={i}
                  variant="ghost"
                  size="sm"
                  className="text-xs h-7"
                  onClick={() => setActive({ intent: r.intent, entities: {}, missing_fields: [], confidence: 1 })}
                  title={r.utterance}
                >
                  <span className="opacity-60 mr-1.5">{r.intent}</span>
                  <span className="truncate max-w-[180px]">{r.utterance}</span>
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="text-xs text-muted-foreground text-center">
          Tip: press <kbd className="rounded border px-1.5 py-0.5 font-mono">/</kbd> to focus,{' '}
          <kbd className="rounded border px-1.5 py-0.5 font-mono">Esc</kbd> to dismiss.
        </div>
      </div>

      <WidgetProjection
        intent={active?.intent ?? null}
        entities={active?.entities}
        confidence={active?.confidence}
        onClose={() => setActive(null)}
      />
    </div>
  );
}
