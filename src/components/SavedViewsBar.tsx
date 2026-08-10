/**
 * SavedViewsBar — chips for a register's saved filter sets.
 *
 * Purely presentational over `useSavedViews`: it never filters data itself, it
 * only hands the stored filter object back to the register via `onApply`.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BookmarkPlus, X } from 'lucide-react';
import type { SavedView } from '@/hooks/useSavedViews';

export default function SavedViewsBar<T extends Record<string, unknown>>({
  views, activeView, currentFilters, onApply, onSave, onDelete, onClear,
}: {
  views: SavedView<T>[];
  activeView: SavedView<T> | null;
  currentFilters: T;
  onApply: (view: SavedView<T>) => void;
  onSave: (name: string) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
}) {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {views.map((v) => (
        <Badge
          key={v.id}
          variant={activeView?.id === v.id ? 'default' : 'outline'}
          className="cursor-pointer text-[11px] gap-1"
          onClick={() => onApply(v)}
        >
          {v.name}
          <X
            className="h-3 w-3 opacity-60 hover:opacity-100"
            onClick={(e) => { e.stopPropagation(); onDelete(v.id); }}
          />
        </Badge>
      ))}
      {activeView && (
        <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={onClear}>Clear view</Button>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px] gap-1">
            <BookmarkPlus className="h-3.5 w-3.5" /> Save view
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 space-y-2" align="start">
          <p className="text-xs text-muted-foreground">Saves the filters currently applied, just for you.</p>
          <Input
            autoFocus placeholder="View name" value={name} maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.trim()) { onSave(name); setName(''); setOpen(false); }
            }}
          />
          <Button
            size="sm" className="w-full" disabled={!name.trim()}
            onClick={() => { onSave(name); setName(''); setOpen(false); }}
          >
            Save
          </Button>
          <p className="text-[10px] text-muted-foreground break-words">
            {Object.entries(currentFilters)
              .filter(([, v]) => v && v !== 'all' && v !== '')
              .map(([k, v]) => `${k}: ${String(v)}`).join(' · ') || 'No filters applied'}
          </p>
        </PopoverContent>
      </Popover>
    </div>
  );
}