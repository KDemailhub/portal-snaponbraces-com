/**
 * CommandHub — the Fluidic Command Hub workspace.
 * State-based: a single page that morphs via the WidgetProjection layer.
 * Falls back to the legacy CommandCenter view when feature flag `command_hub` is off.
 */
import { lazy, Suspense, useEffect, useMemo, useState, useCallback } from 'react';
import { IntentBar, type ClassifiedIntent } from '@/components/hub/IntentBar';
import { ContextChips } from '@/components/hub/ContextChips';
import { WidgetStack, type StackCard } from '@/components/hub/WidgetStack';
import { HubContextRail, type PinnedEntity } from '@/components/hub/HubContextRail';
import { useRole } from '@/hooks/useRole';
import { useAuth } from '@/hooks/useAuth';
import { isEnabled } from '@/lib/feature-flags';
import { hasWidget, INTENT_ROUTES } from '@/lib/intent-registry';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sparkles, History, FolderOpen } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { IntentChip } from '@/lib/intent-chips';
import type { HubSearchPick } from '@/components/hub/HubLiveSearch';
import { routeForModuleKey } from '@/lib/route-resolver';
import BackButton from '@/components/BackButton';
import RecentActivityFeed from '@/components/feed/RecentActivityFeed';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Activity } from 'lucide-react';

const CommandCenter = lazy(() => import('@/pages/CommandCenter'));

interface Recent { utterance: string; intent: string; ts: number }

export default function CommandHub() {
  const { user } = useAuth();
  const { role } = useRole();
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [stack, setStack] = useState<StackCard[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [pinned, setPinned] = useState<PinnedEntity | null>(null);

  // Add a card to the stack — dedupe by intent+patient so the same widget
  // doesn't pile up. Cap at 6 simultaneous cards (older non-pinned drop off).
  const pushCard = useCallback((card: Omit<StackCard, 'id'>) => {
    setStack((prev) => {
      const key = `${card.intent}:${(card.entities as { patient_id?: string } | undefined)?.patient_id ?? ''}`;
      const filtered = prev.filter((c) => `${c.intent}:${(c.entities as { patient_id?: string } | undefined)?.patient_id ?? ''}` !== key);
      const next = [...filtered, { ...card, id: `${key}-${Date.now()}` }];
      // Drop the oldest non-pinned if we exceed 6
      if (next.length > 6) {
        const idx = next.findIndex((c) => !c.pinned);
        if (idx >= 0) next.splice(idx, 1);
      }
      return next;
    });
  }, []);
  const closeCard = useCallback((id: string) => setStack((prev) => prev.filter((c) => c.id !== id)), []);
  const togglePin = useCallback((id: string) => setStack((prev) => prev.map((c) => c.id === id ? { ...c, pinned: !c.pinned } : c)), []);

  useEffect(() => { isEnabled('command_hub').then(setEnabled); }, []);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }, []);

  const handleClassified = (result: ClassifiedIntent, utterance: string) => {
    setRecent((prev) => [{ utterance, intent: result.intent, ts: Date.now() }, ...prev].slice(0, 5));
    if (result.conflict_hint) toast.warning(result.conflict_hint, { duration: 6000 });

    if (result.intent === 'unknown' || result.confidence < 0.4) {
      toast.message('Not sure what you meant', { description: 'Try a chip below or rephrase.' });
      return;
    }

    // open_module → route via single-source nav catalogue.
    if (result.intent === 'open_module') {
      const mod = (result.entities as { module?: string })?.module;
      if (mod) {
        const route = routeForModuleKey(mod, { patientId: pinned?.id });
        if (route) { navigate(route); return; }
      }
    }
    if (result.intent === 'open_graph') { navigate('/graph'); return; }

    // Inject pinned patient as entity if not already provided
    const enriched = pinned && !result.entities?.patient_id
      ? { ...result, entities: { ...result.entities, patient_id: pinned.id, patient_name: pinned.name } }
      : result;

    if (hasWidget(enriched.intent)) pushCard({ intent: enriched.intent, entities: enriched.entities, confidence: enriched.confidence });
    else if (INTENT_ROUTES[enriched.intent]) navigate(INTENT_ROUTES[enriched.intent]);
    else toast.message('No projection for this intent yet.');
  };

  const handleChip = (chip: IntentChip) => {
    const utterance = chip.hint ?? chip.label;
    const baseEntities = pinned ? { patient_id: pinned.id, patient_name: pinned.name } : {};
    if (hasWidget(chip.key)) {
      pushCard({ intent: chip.key, entities: baseEntities, confidence: 1 });
      setRecent((prev) => [{ utterance, intent: chip.key, ts: Date.now() }, ...prev].slice(0, 5));
    } else if (INTENT_ROUTES[chip.key]) {
      navigate(INTENT_ROUTES[chip.key]);
    }
  };

  // Live-search row picked → navigate to the record (primary intent) AND
  // pin the related patient for fast follow-up actions. Pinning happens as a
  // side-effect with a toast so the user always sees a result from the click.
  const handlePickEntity = useCallback((p: HubSearchPick) => {
    if (p.type === 'patient') {
      setPinned({ type: 'patient', id: p.id, name: p.label, meta: null });
      toast.success(`Opening ${p.label}`, { description: 'Pinned to the rail for quick actions.' });
      navigate(`/patient/${p.id}`);
      return;
    }
    if (p.type === 'aligner' && p.patient_id) {
      setPinned({ type: 'patient', id: p.patient_id, name: p.patient_name ?? 'Patient', meta: 'Aligner active' });
      pushCard({ intent: 'aligner_manage', entities: { patient_id: p.patient_id, treatment_id: p.id }, confidence: 1 });
      return;
    }
    if (p.type === 'invoice') { navigate(`/billing/${p.id}`); return; }
    if (p.type === 'case' && p.patient_name) { navigate('/cases'); return; }
    if (p.patient_id) { navigate(`/patient/${p.patient_id}`); return; }
  }, [navigate, pushCard]);

  const handleRailAction = (action: 'start_aligners' | 'aligner_manage' | 'log_finding' | 'create_invoice') => {
    if (!pinned) return;
    const intentMap = {
      start_aligners: 'start_aligner_treatment',
      aligner_manage: 'aligner_manage',
      log_finding: 'log_finding',
      create_invoice: 'create_invoice',
    } as const;
    pushCard({
      intent: intentMap[action],
      entities: { patient_id: pinned.id, patient_name: pinned.name },
      confidence: 1,
    });
  };

  if (enabled === false) {
    return (
      <Suspense fallback={<div className="p-6">Loading…</div>}>
        <CommandCenter />
      </Suspense>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-background via-background to-muted/30">
      <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-primary/10 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-32 -right-32 h-96 w-96 rounded-full bg-accent/10 blur-3xl" aria-hidden />

      {typeof window !== 'undefined' && window.history.length > 1 && (
        <div className="absolute top-4 left-4 z-10">
          <BackButton fallback="/" />
        </div>
      )}

      <div className="relative mx-auto grid min-h-screen max-w-7xl grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 px-4 pt-12 pb-24">
        <div className="flex flex-col items-center gap-8">
          <header className="text-center space-y-2">
            <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5" /> Command Hub
            </div>
            <h1 className="text-3xl md:text-4xl font-semibold">
              {greeting}{user?.email ? `, ${user.email.split('@')[0]}` : ''}.
            </h1>
            <p className="text-sm text-muted-foreground">Type to search · end with "?" to ask AI · pin a patient for fast actions.</p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <Button asChild variant="ghost" size="sm" className="text-xs h-7 gap-1.5">
                <Link to="/submitted-cases"><FolderOpen className="h-3.5 w-3.5" /> Browse all cases →</Link>
              </Button>
            </div>
          </header>

          <IntentBar role={role ?? undefined} onClassified={handleClassified} onPickEntity={handlePickEntity} patientContext={pinned ? { id: pinned.id, name: pinned.name } : null} />

          <ContextChips role={role ?? undefined} onPick={handleChip} />

          {recent.length > 0 && (
            <div className="w-full max-w-2xl">
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                <History className="h-3.5 w-3.5" /> Recent intents
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((r, i) => (
                  <Button
                    key={i} variant="ghost" size="sm" className="text-xs h-7"
                    onClick={() => pushCard({ intent: r.intent, entities: pinned ? { patient_id: pinned.id } : {}, confidence: 1 })}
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
            <kbd className="rounded border px-1.5 py-0.5 font-mono">/</kbd> focus ·{' '}
            <kbd className="rounded border px-1.5 py-0.5 font-mono">↑↓</kbd> navigate ·{' '}
            <kbd className="rounded border px-1.5 py-0.5 font-mono">Enter</kbd> open ·{' '}
            <kbd className="rounded border px-1.5 py-0.5 font-mono">Esc</kbd> dismiss
          </div>
        </div>

        <aside className="hidden lg:flex sticky top-12 self-start flex-col gap-4 max-h-[calc(100vh-3rem)] overflow-y-auto pr-1">
          {pinned ? (
            <HubContextRail entity={pinned} onUnpin={() => setPinned(null)} onAction={handleRailAction} />
          ) : (
            <div className="rounded-xl border border-dashed border-border/50 p-6 text-center text-xs text-muted-foreground bg-card/40">
              Click a patient in search results to pin them here for one-tap actions.
            </div>
          )}
          <RecentActivityFeed />
        </aside>
      </div>

      <WidgetStack
        cards={stack}
        onClose={closeCard}
        onTogglePin={togglePin}
      />

      {/* Mobile: floating Activity panel (PWA-safe, respects safe-area) */}
      <div className="lg:hidden fixed right-4 z-40" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}>
        <Sheet>
          <SheetTrigger asChild>
            <Button size="icon" className="h-12 w-12 rounded-full shadow-lg" aria-label="Recent activity">
              <Activity className="h-5 w-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-[92vw] sm:max-w-md overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Recent activity</SheetTitle>
            </SheetHeader>
            <div className="mt-4">
              <RecentActivityFeed />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
}
