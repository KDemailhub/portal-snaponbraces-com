/**
 * HubContextRail — pinned-entity rail showing the active patient/case
 * with one-tap relational chips. Replaces the need to navigate sidebar.
 *
 * Keeps zero global state — the parent owns the pinned entity.
 */
import { X, FileText, Receipt, MessageSquare, Image as ImageIcon, Activity, Map, Stethoscope } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';


export interface PinnedEntity {
  type: 'patient';
  id: string;
  name: string;
  meta?: string | null;
}

interface Props {
  entity: PinnedEntity | null;
  onUnpin: () => void;
  onAction: (action: 'start_aligners' | 'aligner_manage' | 'log_finding' | 'create_invoice') => void;
  className?: string;
}

export function HubContextRail({ entity, onUnpin, onAction, className }: Props) {
  const navigate = useNavigate();

  /**
   * The journey is a public share link, keyed by the project's share token —
   * not by its internal id. Look the token up, and say so plainly when the
   * project has no live link rather than sending anyone to a dead page.
   */
  const openJourney = async () => {
    if (!entity) return;
    const { data, error } = await supabase
      .from('patients')
      .select('share_token, share_token_revoked_at')
      .eq('id', entity.id)
      .maybeSingle();
    if (error) { toast.error('Could not check the journey link. Try again.'); return; }
    if (!data?.share_token || data.share_token_revoked_at) {
      toast.error('This project has no active journey link. Open the project and use Sharing & links.');
      return;
    }
    navigate(`/journey/${data.share_token}`);
  };

  if (!entity) return null;


  return (
    <Card className={`p-4 space-y-3 bg-card/80 backdrop-blur-xl border-primary/20 ${className ?? ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-wider">
            Pinned <Badge variant="secondary" className="text-[10px]">{entity.type}</Badge>
          </div>
          <h3 className="text-base font-semibold truncate mt-1">{entity.name}</h3>
          {entity.meta && <p className="text-xs text-muted-foreground truncate">{entity.meta}</p>}
        </div>
        <Button variant="ghost" size="icon" onClick={onUnpin} aria-label="Unpin">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <RailButton icon={Activity} label="Start aligners" onClick={() => onAction('start_aligners')} />
        <RailButton icon={Activity} label="Aligner manage" onClick={() => onAction('aligner_manage')} />
        <RailButton icon={Stethoscope} label="Log finding" onClick={() => onAction('log_finding')} />
        <RailButton icon={Receipt} label="New invoice" onClick={() => onAction('create_invoice')} />
        <RailButton icon={FileText} label="Open journey" onClick={openJourney} />
        <RailButton icon={MessageSquare} label="Messages" onClick={() => navigate(`/messages?patient=${entity.id}`)} />
        <RailButton icon={ImageIcon} label="Assets" onClick={() => navigate(`/assets?patient=${entity.id}`)} />
        <RailButton icon={Map} label="Workbench" onClick={() => navigate(`/patient/${entity.id}`)} />
      </div>
    </Card>
  );
}

function RailButton({ icon: Icon, label, onClick }:
  { icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" className="justify-start h-9" onClick={onClick}>
      <Icon className="h-3.5 w-3.5 mr-2" />
      <span className="truncate text-xs">{label}</span>
    </Button>
  );
}
