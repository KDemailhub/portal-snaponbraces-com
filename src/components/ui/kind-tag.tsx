/**
 * KindTag — the small label that always sits beside a name so an organisation
 * and a same-named record can never be confused.
 *
 * One style, one position (immediately after the name), everywhere: lists,
 * search results, pickers, chips, dialog titles, page headers.
 */
import * as React from 'react';
import { Building2, MapPin, User, Users } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { kindTagText, OBJECT_KIND_MEANING, type ObjectKind } from '@/lib/object-kind';

const ICON: Record<ObjectKind, React.ComponentType<{ className?: string }>> = {
  organisation: Building2,
  record: MapPin,
  person: User,
  circle: Users,
};

const TONE: Record<ObjectKind, string> = {
  organisation: 'border-primary/30 bg-primary/10 text-primary',
  record: 'border-border bg-muted text-muted-foreground',
  person: 'border-border bg-muted text-muted-foreground',
  circle: 'border-border bg-muted text-muted-foreground',
};

export interface KindTagProps {
  kind: ObjectKind;
  /** For records: clinic / lab / company / doctor / vendor. */
  subtype?: string | null;
  /** Hide the glyph where space is tight. */
  iconOnly?: boolean;
  className?: string;
}

export function KindTag({ kind, subtype, iconOnly, className }: KindTagProps) {
  const Icon = ICON[kind];
  const text = kindTagText(kind, subtype);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0 text-[10px] font-medium uppercase leading-4 tracking-wide',
            TONE[kind],
            className,
          )}
          aria-label={`${text} — ${OBJECT_KIND_MEANING[kind]}`}
        >
          <Icon className="h-3 w-3" aria-hidden />
          {!iconOnly && text}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {text} · {OBJECT_KIND_MEANING[kind]}
      </TooltipContent>
    </Tooltip>
  );
}

export default KindTag;
