/**
 * ContentCard + CardActions + DataRow — depth levels 3 and 4
 * (docs/visual-hierarchy-proposal.md §2, §6).
 *
 * CARD  bg --card · 1px --border · radius-lg · NO shadow at rest (shadow-sm on hover only
 *       when clickable). Cards never nest: a card inside a card becomes a row group.
 * ROW   inside a card, separated by border-b only, 44px min height, hover bg --muted/40.
 *
 * CardActions contract (fixed app-wide, so muscle memory transfers):
 *   1. at most TWO visible actions — primary + one frequent secondary; rest go in ⋯
 *   2. destructive lives ONLY inside ⋯, separated, in --destructive text
 *   3. no icon-only action without an aria-label
 *   4. order: view · edit · share · download · ⋯(rest, then destructive)
 *   5. on <sm: one primary + ⋯, action bar below the title, full width, 44px targets
 */
import * as React from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export interface CardMenuAction {
  label: string;
  onSelect?: () => void;
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Always supply one when disabled — a disabled control carries a reason. */
  reason?: string;
}

export interface CardActionsProps {
  /** The one filled action. */
  primary?: React.ReactNode;
  /** At most one frequent secondary (outline/ghost). Hidden below sm. */
  secondary?: React.ReactNode;
  /** Everything else. Rendered inside the ⋯ menu. */
  menu?: CardMenuAction[];
  /** Destructive items — forced into a separated group at the bottom of ⋯. */
  destructive?: CardMenuAction[];
  className?: string;
}

export function CardActions({ primary, secondary, menu, destructive, className }: CardActionsProps) {
  const hasMenu = (menu?.length ?? 0) + (destructive?.length ?? 0) > 0;
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      {secondary && <span className="hidden sm:inline-flex">{secondary}</span>}
      {primary}
      {hasMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More actions" className="h-9 w-9">
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {secondary && <div className="p-1 sm:hidden">{secondary}</div>}
            {menu?.map((a) => (
              <DropdownMenuItem
                key={a.label}
                disabled={a.disabled}
                onSelect={() => a.onSelect?.()}
                title={a.disabled ? a.reason : undefined}
              >
                {a.icon && <span className="mr-2 [&_svg]:h-4 [&_svg]:w-4">{a.icon}</span>}
                <span className="truncate">{a.label}</span>
              </DropdownMenuItem>
            ))}
            {destructive?.length ? (
              <>
                <DropdownMenuSeparator />
                {destructive.map((a) => (
                  <DropdownMenuItem
                    key={a.label}
                    disabled={a.disabled}
                    onSelect={() => a.onSelect?.()}
                    title={a.disabled ? a.reason : undefined}
                    className="text-destructive focus:text-destructive"
                  >
                    {a.icon && <span className="mr-2 [&_svg]:h-4 [&_svg]:w-4">{a.icon}</span>}
                    <span className="truncate">{a.label}</span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

export interface ContentCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  status?: React.ReactNode;
  actions?: React.ReactNode;
  /** Removes body padding — use when the card contains only DataRows. */
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}

export function ContentCard({
  title,
  subtitle,
  status,
  actions,
  flush,
  className,
  bodyClassName,
  children,
}: ContentCardProps) {
  return (
    <div className={cn('rounded-lg border border-border bg-card', className)}>
      {(title || status || actions) && (
        <div className="grid grid-cols-[minmax(0_1fr)_auto] items-start gap-2 border-b border-border px-3 py-2.5 sm:flex sm:items-center sm:justify-between">
          <div className="min-w-0">
            {title && (
              <div className="truncate text-sm font-medium text-foreground">{title}</div>
            )}
            {subtitle && (
              <div className="truncate text-xs text-muted-foreground">{subtitle}</div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {status}
            {actions}
          </div>
        </div>
      )}
      <div className={cn(flush ? '' : 'p-3', bodyClassName)}>{children}</div>
    </div>
  );
}

export interface DataRowProps {
  label: React.ReactNode;
  value?: React.ReactNode;
  /** Whole-row navigation — only when the ENTIRE row goes to one place. */
  to?: string;
  trailing?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}

export function DataRow({ label, value, to, trailing, className, children }: DataRowProps) {
  const inner = (
    <div
      className={cn(
        'flex min-h-11 flex-col gap-0.5 border-b border-border px-3 py-2 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3',
        to && 'transition-colors hover:bg-muted/40',
        className,
      )}
    >
      <div className="min-w-0 text-[11px] uppercase tracking-wide text-muted-foreground sm:text-xs sm:normal-case sm:tracking-normal">
        {label}
      </div>
      <div className="flex min-w-0 items-center gap-2 text-sm text-foreground">
        <span className="min-w-0 break-words">{value ?? children}</span>
        {trailing}
      </div>
    </div>
  );
  if (!to) return inner;
  return (
    <Link to={to} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {inner}
    </Link>
  );
}

export default ContentCard;
