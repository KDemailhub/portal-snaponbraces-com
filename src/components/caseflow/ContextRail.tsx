import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { safeNum } from '@/lib/money';
import { Button } from '@/components/ui/button';
import { ClipboardList, FileText, DollarSign, Factory, FolderOpen, MessageSquare, CheckSquare } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';

interface RailData {
  patientId: string;
  findingsCount: number;
  plansCount: number;
  invoiceTotal: number;
  invoiceBalance: number;
  productionStage?: string | null;
  filesCount: number;
  tasksOpen: number;
  unreadMessages: number;
}

const Row = ({ icon: Icon, label, value, onClick, accent }: { icon: React.ElementType; label: string; value: string | number; onClick: () => void; accent?: boolean }) => (
  <button onClick={onClick} className="w-full flex items-center justify-between rounded-md px-2 py-2 hover:bg-accent transition-colors text-left">
    <span className="flex items-center gap-2 text-xs">
      <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      <span className="font-medium">{label}</span>
    </span>
    <Badge variant={accent ? 'default' : 'outline'} className="text-[10px]">{value}</Badge>
  </button>
);

export default function ContextRail({ data }: { data: RailData }) {
  const nav = useNavigate();
  const { patientId } = data;
  return (
    <div className="h-full overflow-y-auto p-3 space-y-3">
      <Card className="p-2">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground px-2 pb-1">Project details</p>
        <Row icon={ClipboardList} label="Findings" value={data.findingsCount} onClick={() => nav(`/clinical-notes/${patientId}`)} />
        <Row icon={FileText} label="Plans" value={data.plansCount} onClick={() => nav(`/patient/${patientId}`)} />
        <Row icon={DollarSign} label="Balance" value={data.invoiceBalance > 0 ? `$${safeNum(data.invoiceBalance).toFixed(0)}` : 'Paid'} accent={data.invoiceBalance > 0} onClick={() => nav('/billing')} />
        <Row icon={Factory} label="Lab stage" value={data.productionStage || '—'} onClick={() => nav('/production')} />
        <Row icon={FolderOpen} label="Files" value={data.filesCount} onClick={() => nav('/assets')} />
        <Row icon={CheckSquare} label="Open tasks" value={data.tasksOpen} accent={data.tasksOpen > 0} onClick={() => nav(`/patient/${patientId}`)} />
        <Row icon={MessageSquare} label="Messages" value={data.unreadMessages} accent={data.unreadMessages > 0} onClick={() => nav('/messages')} />
      </Card>

      <Card className="p-3 space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Quick actions</p>
        <div className="grid grid-cols-2 gap-1.5">
          <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => nav(`/clinical-notes/${patientId}`)}>+ Note</Button>
          <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => nav('/case-submission')}>+ File</Button>
          <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => nav('/billing/new')}>+ Invoice</Button>
          <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => nav('/messages')}>+ Message</Button>
        </div>
      </Card>
    </div>
  );
}
