/**
 * TabBar — browser-tab style horizontal nav strip rendered under the header.
 *
 * - Auto-tracks route changes and upserts a tab.
 * - Click a tab to navigate; close (×) to remove. If closing the active tab,
 *   activate the most-recently-used remaining tab (or fall back to "/").
 * - Right-click a tab → context menu: Close, Close others, Close all.
 * - Per-tab scroll position is restored on activation, saved on deactivation.
 * - Hidden on the home/Index route and on auth/public routes.
 *
 * This complements RecentlyViewedStrip (which is a passive history pill row)
 * with an active "currently open" tab model — like a browser.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { X, Plus, FileText, User, Receipt, ClipboardList, Wrench, LayoutGrid, FileSpreadsheet, ChevronDown } from 'lucide-react';
import {
  useOpenTabs, upsertTab, setTabScroll, getTabScroll, setTabTitle, isTabbableRoute, deriveTabMeta, getRouteTabId, type OpenTab,
} from '@/hooks/useOpenTabs';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useRole } from '@/hooks/useRole';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';

const ICONS: Record<OpenTab['kind'], typeof FileText> = {
  patient: User,
  plan: ClipboardList,
  invoice: Receipt,
  case: FileSpreadsheet,
  job: Wrench,
  module: LayoutGrid,
  page: FileText,
};

const KIND_COLORS: Record<OpenTab['kind'], string> = {
  patient: 'border-blue-500/40',
  plan: 'border-purple-500/40',
  invoice: 'border-emerald-500/40',
  case: 'border-amber-500/40',
  job: 'border-orange-500/40',
  module: 'border-border',
  page: 'border-border',
};

function fullRoute(loc: { pathname: string; search: string }): string {
  return loc.pathname + (loc.search || '');
}

/** Best-effort — fetch a friendly title for entity routes (patient, plan, invoice). */
async function fetchFriendlyTitle(route: string): Promise<string | null> {
  try {
    const path = route.split('?')[0];
    const m = path.match(/^\/patient\/([0-9a-f-]+)$/i);
    if (m) {
      const { data } = await supabase.from('patients').select('patient_name').eq('id', m[1]).maybeSingle();
      return data?.patient_name || null;
    }
    const planMatch = path.match(/^\/plan\/([0-9a-f-]+)$/i);
    if (planMatch) {
      const { data } = await supabase
        .from('treatment_plans')
        .select('plan_name, phases(patients(patient_name))')
        .eq('id', planMatch[1])
        .maybeSingle();
      if (data) {
        const pn = (data as any).phases?.patients?.patient_name;
        return pn ? `${pn} · ${data.plan_name || 'Plan'}` : (data.plan_name || 'Plan');
      }
      return null;
    }
    const invMatch = path.match(/^\/billing\/([0-9a-f-]+)$/i);
    if (invMatch) {
      const { data } = await supabase.from('invoices').select('invoice_number, patients(patient_name)').eq('id', invMatch[1]).maybeSingle();
      if (data) {
        const pn = (data as any).patients?.patient_name;
        return pn ? `${data.invoice_number || 'Inv'} · ${pn}` : (data.invoice_number || 'Invoice');
      }
      return null;
    }
    const woMatch = path.match(/^\/work-order\/([0-9a-f-]+)$/i);
    if (woMatch) {
      const { data } = await supabase
        .from('production_jobs')
        .select('display_id, patients(patient_name)')
        .eq('id', woMatch[1])
        .maybeSingle();
      if (data) {
        const pn = (data as any).patients?.patient_name;
        return pn ? `${data.display_id || 'Job'} · ${pn}` : (data.display_id || 'Work Order');
      }
      return null;
    }
  } catch { /* ignore */ }
  return null;
}

export default function TabBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isPatient } = useRole();
  const { tabs, close, closeOthers, closeAll } = useOpenTabs();
  const stripRef = useRef<HTMLDivElement>(null);
  const prevRouteRef = useRef<string>('');
  const [, force] = useState(0);

  const route = fullRoute(location);
  const activeId = getRouteTabId(route);

  // Save scroll position of previous route on every navigation,
  // then upsert the new tab.
  useEffect(() => {
    if (!isTabbableRoute(location.pathname)) {
      prevRouteRef.current = route;
      return;
    }
    // Save outgoing scroll
    if (prevRouteRef.current && prevRouteRef.current !== route) {
      const main = document.querySelector('main[class*="overflow-auto"]') as HTMLElement | null;
      const y = main?.scrollTop ?? window.scrollY;
      setTabScroll(prevRouteRef.current, y);
    }

    // Tab discipline: only auto-upsert "entity" routes (patient/plan/invoice/case/job).
    // Module pages (Dashboard, Kanban, Billing list, etc.) only become tabs when
    // the user explicitly opens them in a tab (shift/ctrl-click, "open in tab").
    const meta = deriveTabMeta(route);
    const isEntity = meta.kind !== 'module' && meta.kind !== 'page';
    const alreadyOpen = tabs.some((t) => t.id === getRouteTabId(route));
    if (isEntity || alreadyOpen) {
      upsertTab(route);
    }
    prevRouteRef.current = route;

    // Restore scroll for incoming tab (on next paint, after content mounts)
    const restoreY = getTabScroll(route);
    if (restoreY > 0) {
      requestAnimationFrame(() => {
        const main = document.querySelector('main[class*="overflow-auto"]') as HTMLElement | null;
        if (main) main.scrollTo({ top: restoreY });
        else window.scrollTo({ top: restoreY });
      });
    }

    // Async — fetch friendly entity title and patch tab
    if (isEntity || alreadyOpen) {
      fetchFriendlyTitle(route).then((title) => {
        if (title) {
          setTabTitle(route, title);
          force((n) => n + 1);
        }
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  // Auto-scroll active tab into view
  useEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(activeId)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }, [activeId, tabs.length]);

  // Publish --tabbar-h so FloatingDock + Layout can clear the strip.
  // Bar is now always visible on tabbable routes (even with 0 tabs) so users
  // can always pin the current page from anywhere.
  const visible = !isPatient && isTabbableRoute(location.pathname);
  useEffect(() => {
    const root = document.documentElement;
    if (visible) root.style.setProperty('--tabbar-h', '40px');
    else root.style.removeProperty('--tabbar-h');
    return () => { root.style.removeProperty('--tabbar-h'); };
  }, [visible]);

  // Hide on patient role and on non-tabbable routes
  if (isPatient) return null;
  if (!isTabbableRoute(location.pathname)) return null;

  const currentRouteHasTab = tabs.some((t) => t.id === activeId);
  const handlePinCurrent = () => {
    if (!currentRouteHasTab) upsertTab(route);
  };

  const handleClose = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    closeTabById(tabId);
  };

  const closeTabById = (tabId: string) => {
    const wasActive = tabId === activeId;
    const remaining = tabs.filter((t) => t.id !== tabId);
    close(tabId);
    if (wasActive) {
      const next = [...remaining].sort((a, b) => b.visitedAt - a.visitedAt)[0];
      navigate(next ? next.route : '/');
    }
  };

  // Middle-click to close
  const handleAuxClick = (e: React.MouseEvent, tabId: string) => {
    if (e.button === 1) handleClose(e, tabId);
  };

  return (
    <div
      data-tabbar-root
      style={{ ['--tabbar-h' as any]: '40px' }}
      className="border-t border-border/50 bg-card/95 backdrop-blur-md shadow-[0_-2px_8px_-4px_rgba(0,0,0,0.1)] fixed left-0 right-0 md:left-64 md:right-0 z-40 bottom-14 md:bottom-0 pb-[env(safe-area-inset-bottom)] md:pb-0"
    >
      <div className="container mx-auto px-1 sm:px-4 relative">
        <div className="flex items-stretch">
          <div
            ref={stripRef}
            className="flex-1 flex items-center gap-1 overflow-x-auto scrollbar-thin py-1 pr-[120px] [scrollbar-width:thin] [-ms-overflow-style:none] [&::-webkit-scrollbar]:h-1"
            style={{ scrollbarWidth: 'thin' }}
          >
            {tabs.length === 0 && (
              <span className="text-[11px] text-muted-foreground italic px-2">
                No pinned tabs — use <kbd className="px-1 rounded bg-muted text-foreground">+</kbd> to pin this page
              </span>
            )}
            {tabs
            .sort((a, b) => a.visitedAt - b.visitedAt)
            .map((tab) => {
              const Icon = ICONS[tab.kind] || FileText;
              const isActive = tab.id === activeId;
              return (
                <ContextMenu key={tab.id}>
                  <ContextMenuTrigger asChild>
                    <button
                      data-tab-id={tab.id}
                      onClick={() => navigate(tab.route)}
                      onAuxClick={(e) => handleAuxClick(e, tab.id)}
                      title={tab.route}
                      className={cn(
                        'group shrink-0 flex items-center gap-1.5 pl-2 pr-0.5 h-7 rounded-t-md rounded-b-none border-t border-x text-xs transition-all max-w-[110px] sm:max-w-[200px] -mb-px',
                        isActive
                          ? cn('bg-background shadow-sm border-t-2 border-b-0', KIND_COLORS[tab.kind])
                          : 'bg-muted/30 border-transparent hover:bg-muted/60 text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Icon className={cn('w-3 h-3 shrink-0', isActive ? 'text-primary' : '')} />
                      <span className="truncate font-medium">{tab.title}</span>
                      <span
                        role="button"
                        aria-label="Close tab"
                        onClick={(e) => handleClose(e, tab.id)}
                        className={cn(
                          'shrink-0 p-0.5 rounded hover:bg-destructive/20 hover:text-destructive transition-opacity',
                          isActive ? 'opacity-70' : 'opacity-0 group-hover:opacity-70 sm:opacity-0 sm:group-hover:opacity-70',
                          // Always show close on mobile (no hover) for the active tab
                          isActive && 'opacity-100',
                        )}
                      >
                        <X className="w-3 h-3" />
                      </span>
                    </button>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onClick={() => navigate(tab.route)}>Activate</ContextMenuItem>
                    <ContextMenuItem onClick={() => closeTabById(tab.id)}>Close</ContextMenuItem>
                    <ContextMenuItem onClick={() => { closeOthers(tab.id); if (tab.id !== activeId) navigate(tab.route); }}>Close others</ContextMenuItem>
                    <ContextMenuItem onClick={() => { closeAll(); navigate('/'); }} className="text-destructive">
                      Close all tabs
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })}
          </div>

          {/* Right-edge action cluster: gradient fade + overflow sheet + "+" */}
          <div className="absolute right-0 top-0 h-full flex items-center gap-1 pr-1 sm:pr-4 pl-6 bg-gradient-to-l from-card via-card/95 to-transparent z-10">
            {/* Tab overflow list — handy on mobile where horizontal scroll hides tabs */}
            <Sheet>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  title="All open tabs"
                  aria-label="All open tabs"
                >
                  <ChevronDown className="w-4 h-4" />
                </Button>
              </SheetTrigger>
              <SheetContent side="bottom" className="max-h-[70vh] overflow-y-auto">
                <SheetHeader>
                  <div className="flex items-center justify-between gap-2">
                    <SheetTitle>Open tabs ({tabs.length})</SheetTitle>
                    {tabs.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-[11px] text-destructive hover:text-destructive"
                        onClick={() => closeAll()}
                        onClick={() => { closeAll(); navigate('/'); }}
                      >
                        Close all
                      </Button>
                    )}
                  </div>
                </SheetHeader>
                <div className="mt-3 space-y-1">
                  {tabs
                    .slice()
                    .sort((a, b) => b.visitedAt - a.visitedAt)
                    .map((tab) => {
                      const Icon = ICONS[tab.kind] || FileText;
                      const isActive = tab.id === activeId;
                      return (
                        <div
                          key={tab.id}
                          className={cn(
                            'flex items-center gap-2 p-2 rounded-md hover:bg-accent cursor-pointer',
                            isActive && 'bg-accent/60',
                          )}
                          onClick={() => navigate(tab.route)}
                        >
                          <Icon className="w-4 h-4 shrink-0 text-primary" />
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">{tab.title}</div>
                            <div className="text-[10px] text-muted-foreground truncate">{tab.route}</div>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            onClick={(e) => { e.stopPropagation(); handleClose(e, tab.id); }}
                            aria-label="Close tab"
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      );
                    })}
                  {tabs.length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No tabs open</p>
                  )}
                </div>
              </SheetContent>
            </Sheet>

            {/* Pin current page — only when not already a tab */}
            {!currentRouteHasTab && (
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7 shrink-0"
                title="Pin this page as a tab"
                aria-label="Pin this page"
                onClick={handlePinCurrent}
              >
                <Plus className="w-3.5 h-3.5" />
              </Button>
            )}

            {/* Quick Nav — open new tab via search */}
            <Button
              variant="default"
              size="icon"
              className="h-7 w-8 shrink-0 shadow-md rounded-md"
              title="Open new tab (Quick Nav)"
              aria-label="Open new tab"
              onClick={() => window.dispatchEvent(new CustomEvent('lov:open-quick-nav'))}
            >
              <Plus className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
