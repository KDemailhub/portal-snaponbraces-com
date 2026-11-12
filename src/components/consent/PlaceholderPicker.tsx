import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { Braces } from 'lucide-react';
import { CONSENT_PLACEHOLDERS, type PlaceholderDef } from '@/lib/consent-placeholders';

interface Props {
  onInsert: (token: string) => void;
  compact?: boolean;
}

export default function PlaceholderPicker({ onInsert, compact }: Props) {
  const groups = CONSENT_PLACEHOLDERS.reduce<Record<string, PlaceholderDef[]>>((acc, p) => {
    (acc[p.group] ||= []).push(p);
    return acc;
  }, {});

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size={compact ? 'sm' : 'default'} className="gap-1">
          <Braces className="w-3.5 h-3.5" /> Insert detail
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[360px] p-3 max-h-[60vh] overflow-y-auto" align="start">
        <p className="text-[10px] text-muted-foreground mb-2">Choose a detail to insert where your cursor is.</p>
        <div className="space-y-3">
          {Object.entries(groups).map(([group, items]) => (
            <div key={group}>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">{group}</p>
              <div className="flex flex-wrap gap-1">
                {items.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => onInsert(`{{${p.key}}}`)}
                    className="text-[10px] px-2 py-1 rounded border bg-muted/40 hover:bg-primary/10 hover:border-primary/40 transition"
                    title={`{{${p.key}}}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 pt-2 border-t flex flex-wrap gap-1">
          <Badge variant="outline" className="text-[9px]">Tip</Badge>
          <span className="text-[10px] text-muted-foreground">Details that are not recognised are left blank.</span>
        </div>
      </PopoverContent>
    </Popover>
  );
}
