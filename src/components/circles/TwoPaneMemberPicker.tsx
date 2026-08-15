/**
 * TwoPaneMemberPicker — the ONE two-pane transfer picker.
 *
 * Available on the left, already-in on the right, one search box, one type
 * filter. Deliberately generic (`PickableMember`) so Turn 3's resource picker
 * reuses this component instead of a second visual language for the same job.
 *
 * Internals are lifted from UserMultiPicker (search box, type tabs,
 * ScrollArea list rows, avatar + name + tag + type badge, 50-row display cap)
 * so the two pickers look and behave alike.
 */
import { useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Search, Plus, X, Lock } from 'lucide-react';

export type MemberType = 'user' | 'entity' | 'patient' | 'tool' | 'kb_document';

export interface PickableMember {
  id: string;
  type: MemberType;
  label: string;
  tag?: string | null;
}

export type TypeFilter = { key: 'all' | MemberType; label: string; disabled?: boolean; reason?: string };

export const MEMBER_FILTERS: TypeFilter[] = [
  { key: 'all', label: 'All' },
  { key: 'user', label: 'People' },
  { key: 'entity', label: 'Entities' },
  { key: 'patient', label: 'Patients', disabled: true, reason: 'Patients join Circles in a later turn.' },
];

export const RESOURCE_FILTERS: TypeFilter[] = [
  { key: 'all', label: 'All' },
  { key: 'tool', label: 'Tools' },
  { key: 'kb_document', label: 'Knowledge' },
];

interface Props {
  available: PickableMember[];
  selected: PickableMember[];
  onAdd: (m: PickableMember) => void | Promise<void>;
  onRemove: (m: PickableMember) => void | Promise<void>;
  loading?: boolean;
  /** When false, both panes are read-only (no add/remove buttons). */
  canEdit?: boolean;
  notPermittedReason?: string;
  /** Type tabs. Defaults to the member set; pass RESOURCE_FILTERS for resources. */
  filters?: TypeFilter[];
  searchPlaceholder?: string;
  rightLabel?: string;
  emptyRight?: string;
}

export default function TwoPaneMemberPicker({
  available,
  selected,
  onAdd,
  onRemove,
  loading = false,
  canEdit = true,
  notPermittedReason = 'You do not have permission to change this Circle.',
  filters = MEMBER_FILTERS,
  searchPlaceholder = 'Search people and entities…',
  rightLabel = 'In this Circle',
  emptyRight = 'No members yet.',
}: Props) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<'all' | MemberType>('all');

  const inCircle = useMemo(() => new Set(selected.map((s) => `${s.type}:${s.id}`)), [selected]);

  const match = (m: PickableMember) => {
    if (type !== 'all' && m.type !== type) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return m.label.toLowerCase().includes(q) || (m.tag || '').toLowerCase().includes(q);
  };

  const left = useMemo(
    () => available.filter((m) => !inCircle.has(`${m.type}:${m.id}`) && match(m)).slice(0, 50),
    [available, inCircle, query, type],
  );
  const right = useMemo(() => selected.filter(match), [selected, query, type]);

  const row = (m: PickableMember, action: 'add' | 'remove') => (
    <li key={`${m.type}:${m.id}`} className="flex items-center gap-2 px-2.5 py-1.5 text-sm">
      <div className="h-6 w-6 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-medium">
        {(m.label || '?').slice(0, 1).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium">{m.label}</div>
        {m.tag && <div className="truncate text-[10px] text-muted-foreground">{m.tag}</div>}
      </div>
      <Badge variant="outline" className="px-1.5 py-0 text-[10px] capitalize">
        {m.type === 'kb_document' ? 'knowledge' : m.type}
      </Badge>
      {canEdit ? (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-6 w-6"
          aria-label={action === 'add' ? `Add ${m.label}` : `Remove ${m.label}`}
          onClick={() => (action === 'add' ? onAdd(m) : onRemove(m))}
        >
          {action === 'add' ? <Plus className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
        </Button>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex p-1 text-muted-foreground"><Lock className="h-3 w-3" /></span>
          </TooltipTrigger>
          <TooltipContent>{notPermittedReason}</TooltipContent>
        </Tooltip>
      )}
    </li>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 pl-8 text-sm"
          />
        </div>
        <div className="flex items-center gap-1">
          {filters.map((f) =>
            f.disabled ? (
              <Tooltip key={f.key}>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button type="button" size="sm" variant="outline" disabled className="h-8 cursor-not-allowed gap-1 text-xs opacity-60">
                      <Lock className="h-3 w-3" /> {f.label}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{f.reason}</TooltipContent>
              </Tooltip>
            ) : (
              <Button
                key={f.key}
                type="button"
                size="sm"
                variant={type === f.key ? 'default' : 'outline'}
                className="h-8 text-xs"
                onClick={() => setType(f.key)}
              >
                {f.label}
              </Button>
            ),
          )}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-medium text-muted-foreground">Available ({left.length})</div>
          <ScrollArea className="h-64 rounded border">
            {loading ? (
              <div className="p-3 text-xs text-muted-foreground">Loading…</div>
            ) : left.length === 0 ? (
              <div className="p-3 text-xs text-muted-foreground">Nothing left to add.</div>
            ) : (
              <ul className="divide-y">{left.map((m) => row(m, 'add'))}</ul>
            )}
          </ScrollArea>
        </div>
        <div>
          <div className="mb-1 text-xs font-medium text-muted-foreground">{rightLabel} ({selected.length})</div>
          <ScrollArea className="h-64 rounded border">
            {right.length === 0 ? (
              <div className="p-3 text-xs text-muted-foreground">{emptyRight}</div>
            ) : (
              <ul className="divide-y">{right.map((m) => row(m, 'remove'))}</ul>
            )}
          </ScrollArea>
        </div>
      </div>
    </div>
  );
}