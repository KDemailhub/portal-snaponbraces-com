import { useState, useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { CLINICAL_TAG_PRESETS, mergeWithCustomTags, TagPresetCategory } from '@/lib/tag-presets';

interface TagSelectorProps {
  selectedTags: string[];
  onChange: (tags: string[]) => void;
  compact?: boolean;
}

export default function TagSelector({ selectedTags, onChange, compact = false }: TagSelectorProps) {
  const { isAdmin } = useRole();
  const [categories, setCategories] = useState<TagPresetCategory[]>(CLINICAL_TAG_PRESETS);
  const [customInput, setCustomInput] = useState('');

  useEffect(() => {
    // Load admin-created custom tags from presets table
    supabase.from('presets').select('name').eq('category', 'tag').then(({ data }) => {
      const custom = (data || []).map(d => d.name);
      setCategories(mergeWithCustomTags(custom));
    });
  }, []);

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

  return (
    <div className={`space-y-1.5 ${compact ? '' : 'p-2 border rounded-md bg-muted/20'}`}>
      {!compact && <p className="text-[10px] font-medium text-muted-foreground mb-1">Tag Media</p>}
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
}
