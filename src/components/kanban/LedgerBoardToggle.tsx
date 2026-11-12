/**
 * LedgerBoardToggle — segmented control to switch between the Project Ledger
 * (per-patient module ticks at /kanban) and the Module Boards (per-module
 * Kanban at /kanban/board). Persists last choice in localStorage so the user
 * lands back where they were the next time they open Kanban.
 */
import { useEffect } from 'react';
import { Link, useLocation } from '@/lib/router-compat';
import { LayoutList, Columns3 } from 'lucide-react';
import { cn } from '@/lib/utils';

const LS_KEY = 'kanban:lastView';

export type KanbanView = 'ledger' | 'board';

export function rememberKanbanView(v: KanbanView) {
  try { localStorage.setItem(LS_KEY, v); } catch { /* noop */ }
}

export function getRememberedKanbanView(): KanbanView | null {
  try { const v = localStorage.getItem(LS_KEY); return v === 'ledger' || v === 'board' ? v : null; } catch { return null; }
}

export default function LedgerBoardToggle({ active }: { active: KanbanView }) {
  const loc = useLocation();
  useEffect(() => { rememberKanbanView(active); }, [active]);

  const base = 'inline-flex items-center gap-1 px-2.5 h-7 text-[11px] rounded-md transition-colors';
  return (
    <div className="inline-flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label="Status Board view">
      <Link
        to="/kanban"
        role="tab"
        aria-selected={active === 'ledger'}
        className={cn(base, active === 'ledger' ? 'bg-background shadow-xs font-medium' : 'text-muted-foreground hover:text-foreground')}
      >
        <LayoutList className="w-3 h-3" /> By project
      </Link>
      <Link
        to={loc.search?.includes('view=') ? `/kanban/board${loc.search}` : '/kanban/board'}
        role="tab"
        aria-selected={active === 'board'}
        className={cn(base, active === 'board' ? 'bg-background shadow-xs font-medium' : 'text-muted-foreground hover:text-foreground')}
      >
        <Columns3 className="w-3 h-3" /> By stage
      </Link>
    </div>
  );
}
