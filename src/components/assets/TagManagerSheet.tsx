import { Fragment, useMemo, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tags, Pencil, Check, X, Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { isSystemTag } from '@/lib/tag-presets';

interface AssetLite { id: string; tags?: string[] | null }

interface Props {
  allTags: string[];
  assets: AssetLite[];
  isDeletable: (id: string) => boolean;
  onRename: (oldTag: string, newTag: string) => void;
  onDelete: (tag: string) => void;
}

export function TagManagerSheet({ allTags, assets, isDeletable, onRename, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [showSystem, setShowSystem] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const partitioned = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const sys: string[] = [];
    const custom: string[] = [];
    for (const t of allTags) {
      if (ql && !t.toLowerCase().includes(ql)) continue;
      (isSystemTag(t) ? sys : custom).push(t);
    }
    return { sys, custom };
  }, [allTags, q]);

  const countFor = (tag: string) =>
    assets.reduce((n, a) => n + ((a.tags || []).includes(tag) ? 1 : 0), 0);

  const renameTag = async (oldTag: string, newRaw: string) => {
    const newTag = newRaw.trim();
    if (!newTag || newTag === oldTag) { setEditing(null); return; }
    const toUpdate = assets.filter(a => (a.tags || []).includes(oldTag) && isDeletable(a.id));
    for (const a of toUpdate) {
      const newTags = Array.from(new Set((a.tags || []).map(t => t === oldTag ? newTag : t)));
      await supabase.from('assets').update({ tags: newTags } as any).eq('id', a.id);
    }
    onRename(oldTag, newTag);
    setEditing(null);
    toast.success(`Renamed "${oldTag}" → "${newTag}"`);
  };

  const deleteTag = async (tag: string) => {
    if (!confirm(`Remove tag "${tag}" from all assets?`)) return;
    const toUpdate = assets.filter(a => (a.tags || []).includes(tag) && isDeletable(a.id));
    for (const a of toUpdate) {
      const newTags = (a.tags || []).filter(t => t !== tag);
      await supabase.from('assets').update({ tags: newTags } as any).eq('id', a.id);
    }
    onDelete(tag);
    toast.success(`Removed "${tag}"`);
  };

  const Row = ({ tag }: { tag: string }) => {
    const isEditing = editing === tag;
    return (
      <div className="flex items-center justify-between gap-2 py-1.5 px-2 rounded hover:bg-muted/50">
        {isEditing ? (
          <>
            <Input
              value={editValue}
              onChange={e => setEditValue(e.target.value)}
              autoFocus
              className="h-7 text-xs flex-1"
              onKeyDown={e => {
                if (e.key === 'Enter') renameTag(tag, editValue);
                if (e.key === 'Escape') setEditing(null);
              }}
            />
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => renameTag(tag, editValue)}>
              <Check className="w-3.5 h-3.5" />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEditing(null)}>
              <X className="w-3.5 h-3.5" />
            </Button>
          </>
        ) : (
          <>
            <Badge variant="secondary" className="text-[11px] font-normal truncate max-w-[260px]">{tag}</Badge>
            <span className="text-[10px] text-muted-foreground ml-auto">{countFor(tag)}</span>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setEditing(tag); setEditValue(tag); }}>
              <Pencil className="w-3 h-3" />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => deleteTag(tag)}>
              <X className="w-3.5 h-3.5" />
            </Button>
          </>
        )}
      </div>
    );
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="text-xs h-8 mb-3">
          <Tags className="w-3.5 h-3.5 mr-1.5" />
          Manage Tags ({allTags.length})
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md flex flex-col">
        <SheetHeader>
          <SheetTitle>Manage Tags</SheetTitle>
        </SheetHeader>
        <div className="mt-3 relative">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input placeholder="Search tags…" className="pl-8 h-9 text-xs" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="flex-1 overflow-y-auto mt-3 space-y-4">
          <div>
            <p className="text-[10px] uppercase tracking-wide font-medium text-muted-foreground mb-1 px-2">
              Custom &amp; Clinical ({partitioned.custom.length})
            </p>
            {partitioned.custom.length === 0
              ? <p className="text-xs text-muted-foreground px-2 py-1">No custom tags.</p>
              : partitioned.custom.map(t => <Fragment key={t}>{Row({ tag: t })}</Fragment>)}
          </div>
          <div>
            <button
              type="button"
              onClick={() => setShowSystem(s => !s)}
              className="text-[10px] uppercase tracking-wide font-medium text-muted-foreground mb-1 px-2 hover:text-foreground"
            >
              {showSystem ? '▾' : '▸'} System / Auto-generated ({partitioned.sys.length})
            </button>
            {showSystem && (
              partitioned.sys.length === 0
                ? <p className="text-xs text-muted-foreground px-2 py-1">None.</p>
                : partitioned.sys.map(t => <Fragment key={t}>{Row({ tag: t })}</Fragment>)
            )}
            {!showSystem && (
              <p className="text-[10px] text-muted-foreground px-2">Hidden by default — these are auto-generated IDs and source markers.</p>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default TagManagerSheet;