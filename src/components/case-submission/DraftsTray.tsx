import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { FileEdit, Clock, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';

interface DraftRow {
  id: string;
  patient_name: string | null;
  request_type: string | null;
  updated_at: string;
}

interface Props {
  /** Currently-edited draft id (excluded from list) */
  currentId?: string | null;
  /** Bump to force refresh after auto-save */
  refreshKey?: number;
}

export default function DraftsTray({ currentId, refreshKey }: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!user) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('case_requests')
      .select('id, patient_name, request_type, updated_at')
      .eq('user_id', user.id)
      .eq('is_submitted', false)
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false })
      .limit(20);
    if (!error && data) {
      setDrafts(currentId ? data.filter(d => d.id !== currentId) : data);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, [user?.id, currentId, refreshKey]);

  const discard = async (id: string) => {
    const { error } = await supabase.from('case_requests').update({ is_deleted: true }).eq('id', id);
    if (error) { toast.error('Failed to discard'); return; }
    toast.success('Draft discarded');
    setDrafts(prev => prev.filter(d => d.id !== id));
  };

  const count = drafts.length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <FileEdit className="h-4 w-4" />
          Drafts
          {count > 0 && <Badge variant="secondary" className="ml-1">{count}</Badge>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="p-3 border-b">
          <p className="font-medium text-sm">Unsubmitted drafts</p>
          <p className="text-xs text-muted-foreground">Resume any in-progress case</p>
        </div>
        <div className="max-h-96 overflow-y-auto">
          {loading && <p className="p-4 text-sm text-muted-foreground">Loading…</p>}
          {!loading && drafts.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">No other drafts.</p>
          )}
          {drafts.map(d => (
            <div key={d.id} className="flex items-start gap-2 p-3 hover:bg-accent/50 border-b last:border-0">
              <button
                onClick={() => { setOpen(false); navigate(`/case-submission/${d.id}`); }}
                className="flex-1 text-left min-w-0"
              >
                <p className="font-medium text-sm truncate">
                  {d.patient_name || 'Untitled draft'}
                </p>
                <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                  {d.request_type && <span className="truncate">{d.request_type}</span>}
                  <span className="flex items-center gap-1 shrink-0">
                    <Clock className="h-3 w-3" />
                    {formatDistanceToNow(new Date(d.updated_at), { addSuffix: true })}
                  </span>
                </div>
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
                onClick={() => discard(d.id)}
                title="Discard draft"
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
