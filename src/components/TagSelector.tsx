import { useState, useEffect } from 'react';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { CLINICAL_TAG_PRESETS, mergeWithCustomTags, TagPresetCategory } from '@/lib/tag-presets';
import { Tag } from 'lucide-react';

interface TagSelectorProps {
  selectedTags: string[];
  onChange: (tags: string[]) => void;
  compact?: boolean;
  /** Render as a small icon button that opens a popover (for inline per-file tagging) */
  popover?: boolean;
}

export default function TagSelector({ selectedTags, onChange, compact = false, popover = false }: TagSelectorProps) {
  const { isAdmin } = useRole();
  const [categories, setCategories] = useState<TagPresetCategory[]>(CLINICAL_TAG_PRESETS);
  const [customInput, setCustomInput] = useState('');

  const tagTick = usePresetsLive('presets');
  useEffect(() => {
    supabase.from('presets').select('name').eq('is_deleted', false).eq('category', 'tag').limit(300).then(({ data }) => {
      const custom = (data || []).map(d => d.name);
      setCategories(mergeWithCustomTags(custom));
    });
  }, [tagTick]);

  const toggle = (tag: string) => {
    if (selectedTags.includes(tag)) {
      onChange(selectedTags.filter(t => t !== tag));
    } else {
      onChange([...selectedTags, tag]);
    }
  };

  const addCustom = () => {
    if (!customInput.trim() || !isAdmin) return;
    const newTags = customInput.split(',').map(t => t.trim()).filter(Boolean);
    const merged = [...new Set([...selectedTags, ...newTags])];
    onChange(merged);
    setCustomInput('');
  };

  const tagGrid = (
    <div className={`space-y-1.5 ${!popover && !compact ? 'p-2 border rounded-md bg-muted/20' : ''}`}>
      {!compact && !popover && <p className="text-[10px] font-medium text-muted-foreground mb-1">Tag Media</p>}
      {categories.map(cat => (
        <div key={cat.label} className="flex flex-wrap gap-1 items-center">
          <span className="text-[9px] text-muted-foreground font-medium w-16 shrink-0">{cat.label}</span>
          {cat.tags.map(tag => (
            <Badge
              key={tag}
              variant={selectedTags.includes(tag) ? 'default' : 'outline'}
              className={`text-[9px] h-5 px-1.5 cursor-pointer transition-colors select-none ${
                selectedTags.includes(tag) ? '' : 'hover:bg-accent'
              }`}
              onClick={() => toggle(tag)}
            >
              {tag}
            </Badge>
          ))}
        </div>
      ))}
      {isAdmin && (
        <div className="flex items-center gap-1 mt-1">
          <Input
            value={customInput}
            onChange={e => setCustomInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }}
            className="h-5 text-[9px] px-1 flex-1"
            placeholder="Custom tag (admin only)"
          />
        </div>
      )}
    </div>
  );

  if (popover) {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" title="Tag this file">
            <Tag className={`w-3 h-3 ${selectedTags.length > 0 ? 'text-primary' : 'text-muted-foreground'}`} />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-2" side="top" align="start">
          <p className="text-[10px] font-medium text-muted-foreground mb-1.5">Tag this file</p>
          {tagGrid}
          {selectedTags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5 pt-1.5 border-t">
              {selectedTags.map(t => (
                <Badge key={t} variant="default" className="text-[9px] h-4 px-1 gap-0.5">
                  {t}
                  <button onClick={() => toggle(t)} className="ml-0.5 hover:text-destructive">×</button>
                </Badge>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
    );
  }

  return tagGrid;
}
