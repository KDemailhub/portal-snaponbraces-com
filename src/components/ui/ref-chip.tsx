/**
 * RefChip — clickable vs static vs masked, one rule everywhere
 * (docs/visual-hierarchy-proposal.md §5).
 *
 *  clickable  --foreground text, underline on hover, chevron on hover (always on <sm),
 *             real <Link> so middle-click works
 *  static     --muted-foreground, never underlined, cursor-default
 *  masked     no href, shield glyph, "opens in a protected viewer"
 */
import * as React from 'react';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { KindTag } from '@/components/ui/kind-tag';
import type { ObjectKind } from '@/lib/object-kind';

export interface RefChipProps {
  label: React.ReactNode;
  /** Present = clickable. Absent = static. */
  to?: string | null;
  icon?: React.ReactNode;
  masked?: boolean;
  title?: string;
  className?: string;
  onClick?: () => void;
  /** Says WHAT this name is, so an organisation and a same-named record differ. */
  kind?: ObjectKind;
  /** For records: clinic / lab / company / doctor / vendor. */
  kindSubtype?: string | null;
}

const BASE =
  'inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-xs leading-5';

export function RefChip({ label, to, icon, masked, title, className, onClick, kind, kindSubtype }: RefChipProps) {
  const body = (
    <>
      {icon && <span className="shrink-0 [&_svg]:h-3.5 [&_svg]:w-3.5">{icon}</span>}
      <span className="min-w-0 truncate">{label}</span>
      {kind && <KindTag kind={kind} subtype={kindSubtype} />}
    </>
  );

  if (masked) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(BASE, 'cursor-default text-muted-foreground', className)}
            aria-label="Opens in a protected viewer"
          >
            {body}
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </span>
        </TooltipTrigger>
        <TooltipContent>Opens in a protected viewer</TooltipContent>
      </Tooltip>
    );
  }

  if (to) {
    return (
      <Link
        to={to}
        title={title}
        onClick={onClick}
        className={cn(
          BASE,
          'group text-foreground transition-colors hover:bg-muted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        {body}
        <ChevronRight
          className="h-3.5 w-3.5 shrink-0 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
          aria-hidden
        />
      </Link>
    );
  }

  return (
    <span className={cn(BASE, 'cursor-default text-muted-foreground', className)} title={title}>
      {body}
    </span>
  );
}

export default RefChip;
