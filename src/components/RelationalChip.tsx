/**
 * RelationalChip — standardised, role-aware chip used in Kanban cards, Action
 * Center rows, search results, and list tables to point at a related entity.
 *
 * Interactions:
 *   • click          → opens the global RelationalPreviewDrawer
 *   • shift+click    → opens the entity in a new tab (deep link)
 *   • ⌘/ctrl+click   → opens the entity in a new tab (deep link)
 *   • long-press     → opens the drawer (mobile equivalent of click)
 *
 * Hover NEVER opens anything: a panel that appears without being asked for is
 * indistinguishable from a misclick. Interactive chips instead announce
 * themselves visually (ring-able border, hover surface, pointer cursor) so an
 * informational badge is never mistaken for something you can open.
 *
 * The chip is purely presentational glue around `useRelationalNav` and
 * the entity → route map below.  Add new entity types in one place.
 */
import { useCallback, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { useRelationalNav, type EntityType } from '@/hooks/useRelationalNav';
import {
  User, Receipt, FileText, ClipboardList, Factory, Stethoscope, Building2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS: Record<EntityType, LucideIcon> = {
  patient: User,
  invoice: Receipt,
  estimate: FileText,
  case: ClipboardList,
  workorder: ClipboardList,
  plan: FileText,
  remark: FileText,
  production_job: Factory,
  finding: Stethoscope,
  treatment_option: FileText,
};

const ROUTES: Record<EntityType, (id: string) => string> = {
  patient: (id) => `/patient/${id}`,
  invoice: (id) => `/billing/${id}`,
  estimate: (id) => `/billing/estimate/${id}`,
  case: (id) => `/case-submission/${id}`,
  workorder: (id) => `/work-order/${id}`,
  plan: (id) => `/plan/${id}`,
  remark: (id) => `/inbox/all?remark=${id}`,
  production_job: (id) => `/production/job/${id}`,
  finding: (id) => `/clinical-notes?finding=${id}`,
  // Plan options belong to a patient, not a plan — never build /plan/<optionId>.
  treatment_option: (id) => `/clinical-notes?option=${id}`,
};

export interface RelationalChipProps {
  type: EntityType;
  id: string;
  label: string;
  /** Visual variant — outline keeps the chip lightweight inside cards. */
  variant?: 'outline' | 'secondary' | 'default';
  className?: string;
  /** Optional icon override. */
  icon?: LucideIcon;
  /** Render as a static badge (no preview, no nav) — useful for read-only views. */
  inert?: boolean;
}

const LONG_PRESS_DELAY = 450;

export function RelationalChip({
  type, id, label, variant = 'outline', className, icon, inert,
}: RelationalChipProps) {
  const { openPreview } = useRelationalNav();
  const Icon = icon ?? ICONS[type];
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);

  const openInNewTab = useCallback(() => {
    // Open the tab synchronously (pop-up blockers reject async window.open),
    // then point it at the resolved parent route once the lookup returns.
    const win = window.open('about:blank', '_blank', 'noopener,noreferrer');
    void (async () => {
      const { resolveEntityHref } = await import('@/lib/relational-resolve');
      const url = (await resolveEntityHref(type, id)) ?? ROUTES[type]?.(id);
      if (!url) { win?.close(); return; }
      if (win) win.location.replace(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
    })();
  }, [type, id]);

  const handleClick = useCallback((e: React.MouseEvent) => {
    if (inert) return;
    e.stopPropagation();
    e.preventDefault();
    if (longPressedRef.current) { longPressedRef.current = false; return; }
    if (e.shiftKey || e.metaKey || e.ctrlKey) { openInNewTab(); return; }
    openPreview(type, id);
  }, [inert, openPreview, type, id, openInNewTab]);

  const handleTouchStart = useCallback(() => {
    if (inert) return;
    longPressedRef.current = false;
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
      longPressedRef.current = true;
      openPreview(type, id);
    }, LONG_PRESS_DELAY);
  }, [inert, openPreview, type, id]);

  const handleTouchEnd = useCallback(() => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  }, []);

  return (
    <Badge
      variant={variant}
      onClick={handleClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      role={inert ? undefined : 'button'}
      tabIndex={inert ? -1 : 0}
      onKeyDown={(e) => {
        if (inert) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPreview(type, id); }
      }}
      className={cn(
        'gap-1 max-w-[180px] truncate font-normal',
        // Interactive: pointer cursor, live hover surface, visible focus ring.
        !inert && 'cursor-pointer select-none border-border/80 underline-offset-2 '
          + 'transition-colors hover:bg-accent hover:text-accent-foreground hover:decoration-dotted hover:underline '
          + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        // Informational: flat, no cursor change, nothing to click.
        inert && 'cursor-default border-dashed opacity-90',
        className,
      )}
      title={inert ? `${type}: ${label}` : `${type}: ${label} — click to preview, ⇧/⌘-click to open`}
    >
      <Icon className="h-3 w-3 flex-shrink-0" />
      <span className="truncate">{label}</span>
    </Badge>
  );
}

export default RelationalChip;

// Re-export helpers so callers can build chip strips without re-importing icons.
export const ENTITY_ICONS = ICONS;
export const ENTITY_ROUTES = ROUTES;
export { Building2 };
