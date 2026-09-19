import { useState, useEffect } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';
import { Pencil } from 'lucide-react';

interface EditHistoryPopoverProps {
  entityType: string;
  entityId: string;
  showBadge?: boolean;
}

interface EditEntry {
  id: string;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  edited_by: string;
  edited_at: string;
  editor_name?: string;
}

export default function EditHistoryPopover({ entityType, entityId, showBadge = true }: EditHistoryPopoverProps) {
  const [edits, setEdits] = useState<EditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasEdits, setHasEdits] = useState(false);

  useEffect(() => {
    supabase.from('edit_history').select('id', { count: 'exact', head: true })
      .eq('entity_type', entityType).eq('entity_id', entityId)
      .then(({ count }) => setHasEdits((count || 0) > 0));
  }, [entityType, entityId]);

  const loadEdits = async () => {
    if (edits.length > 0) return;
    setLoading(true);
    const { data } = await supabase.from('edit_history')
      .select('*')
      .eq('entity_type', entityType)
      .eq('entity_id', entityId)
      .order('edited_at', { ascending: false })
      .limit(50);
    if (data && data.length > 0) {
      const userIds = [...new Set(data.map(d => d.edited_by))];
      const { data: profiles } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', userIds).limit(500);
      const nameMap: Record<string, string> = {};
      profiles?.forEach(p => { if (p.user_id) nameMap[p.user_id] = p.display_name || 'Unknown'; });
      setEdits(data.map(d => ({ ...d, editor_name: nameMap[d.edited_by] || 'Unknown' })));
    }
    setLoading(false);
  };

  if (!hasEdits && showBadge) return null;
  if (!hasEdits) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Badge variant="outline" className="text-[9px] cursor-pointer hover:bg-accent gap-0.5 h-4" onClick={loadEdits}>
          <Pencil className="w-2 h-2" /> edited
        </Badge>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-h-60 overflow-y-auto p-3" align="start">
        <p className="text-xs font-semibold mb-2">Edit History</p>
        {loading ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading...</p>
        ) : edits.length === 0 ? (
          <p className="text-xs text-muted-foreground">No edits recorded.</p>
        ) : (
          <div className="space-y-2">
            {edits.map(e => (
              <div key={e.id} className="text-[10px] border-b border-border/30 pb-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{e.field_name}</span>
                  <span className="text-muted-foreground">{format(new Date(e.edited_at), 'dd/MM/yyyy HH:mm')}</span>
                </div>
                <div className="flex gap-2 mt-0.5">
                  {e.old_value && <span className="text-destructive line-through truncate max-w-[120px]">{e.old_value}</span>}
                  <span className="text-success truncate max-w-[120px]">{e.new_value || '—'}</span>
                </div>
                <span className="text-muted-foreground">by {e.editor_name}</span>
              </div>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
