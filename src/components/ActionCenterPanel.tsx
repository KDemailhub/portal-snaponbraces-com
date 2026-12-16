/**
 * ActionCenterPanel — unified "things waiting on me" feed.
 *
 * Tabs: All / Approvals / Comments / Mentions / Assigned / Escalations / Captures.
 * Each row offers inline actions gated by usePermissions().
 */
import { useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useActionCenter, type ActionItem, type ActionTab } from '@/hooks/useActionCenter';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { logAction } from '@/lib/audit';
import { toast } from 'sonner';
import { formatProjectDateTime } from '@/lib/format';
import { CheckCircle2, XCircle, MessageSquare, ExternalLink, Loader2, Inbox as InboxIcon, Flag, Users, AlertTriangle, FileEdit } from 'lucide-react';
import { cn } from '@/lib/utils';
import RelationalChip from '@/components/RelationalChip';
import type { EntityType as ChipEntityType } from '@/hooks/useRelationalNav';
import { addPlanRemark } from '@/services/patients';

const ENTITY_CHIP_MAP: Record<string, ChipEntityType> = {
  treatment_plan: 'plan',
  plan_remark: 'remark',
  communication: 'remark',
  production_job: 'production_job',
  invoice: 'invoice',
  agent_alert: 'remark',
};

const TABS: Array<{ id: ActionTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'comments', label: 'Comments' },
  { id: 'mentions', label: 'Mentions' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'escalations', label: 'Escalations' },
  { id: 'captures', label: 'Quick' },
];

const KIND_ICON = {
  plan_approval: Flag,
  mention_remark: MessageSquare,
  mention_message: MessageSquare,
  assigned_job: Users,
  overdue_invoice: AlertTriangle,
  overdue_job: AlertTriangle,
  agent_alert: AlertTriangle,
  quick_capture: FileEdit,
} as const;

export default function ActionCenterPanel() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ActionTab>('all');
  const { items, counts, loading, refresh } = useActionCenter(tab);
  const { can } = usePermissions();
  const { user } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [commentItem, setCommentItem] = useState<ActionItem | null>(null);
  const [commentText, setCommentText] = useState('');

  const openItem = (it: ActionItem) => {
    if (it.link) navigate(it.link);
  };

  const approvePlan = async (it: ActionItem) => {
    if (!user) return;
    setBusyId(it.id);
    try {
      const { error } = await supabase
        .from('treatment_plans')
        .update({ status: 'approved', updated_at: new Date().toISOString() })
        .eq('id', it.entityId);
      if (error) throw error;
      await logAction({
        action: 'Plan Approved (Inbox)',
        target_type: 'treatment_plan',
        target_id: it.entityId,
        target_name: it.title,
        user_id: user.id,
        user_name: user.email || '',
        details: 'Approved from Action Center',
        old_value: 'published',
        new_value: 'approved',
        severity: 'normal',
      });
      toast.success('Plan approved');
      refresh();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to approve');
    } finally {
      setBusyId(null);
    }
  };

  const rejectPlan = async (it: ActionItem) => {
    if (!user) return;
    setBusyId(it.id);
    try {
      const { error } = await supabase
        .from('treatment_plans')
        .update({ status: 'rejected', updated_at: new Date().toISOString() })
        .eq('id', it.entityId);
      if (error) throw error;
      await logAction({
        action: 'Plan Rejected (Inbox)',
        target_type: 'treatment_plan',
        target_id: it.entityId,
        target_name: it.title,
        user_id: user.id,
        user_name: user.email || '',
        details: 'Rejected from Action Center',
        old_value: 'published',
        new_value: 'rejected',
        severity: 'critical',
      });
      toast.success('Plan rejected');
      refresh();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to reject');
    } finally {
      setBusyId(null);
    }
  };

  const submitComment = async () => {
    if (!user || !commentItem || !commentText.trim()) return;
    setBusyId(commentItem.id);
    try {
      if (commentItem.entityType === 'treatment_plan') {
        // Shared service: remark + chat copy + notification, exactly as on the
        // project page. A direct insert here left the conversation incomplete.
        const { error: remarkError } = await addPlanRemark({
          planId: commentItem.entityId,
          userId: user.id,
          userName: user.email || '',
          text: commentText.trim(),
        });
        if (remarkError) throw new Error(remarkError.message);
      } else {
        const { data: inserted, error } = await supabase.from('communications').insert({
          sender_id: user.id,
          sender_name: user.email || 'User',
          subject: `Re: ${commentItem.title}`,
          message: commentText.trim(),
          content: commentText.trim(),
          related_id: commentItem.entityId,
          related_type: commentItem.entityType,
          case_id: commentItem.patientId || null,
          type: 'comment',
        }).select('id').single();
        if (error) throw error;
        if (inserted?.id && commentItem.patientId) {
          try {
            const { notifyCommunicationActivity } = await import('@/lib/communication-activity.functions');
            await notifyCommunicationActivity({ data: { communicationId: inserted.id } });
          } catch { toast.info('Comment saved, but some alerts could not be sent.'); }
        }
      }
      await logAction({
        action: 'Comment Added (Inbox)',
        target_type: commentItem.entityType,
        target_id: commentItem.entityId,
        target_name: commentItem.title,
        user_id: user.id,
        user_name: user.email || '',
        details: commentText.trim().slice(0, 200),
        severity: 'normal',
      });
      toast.success('Comment posted');
      setCommentItem(null);
      setCommentText('');
      refresh();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to post');
    } finally {
      setBusyId(null);
    }
  };

  const renderItem = (it: ActionItem) => {
    const Icon = KIND_ICON[it.kind] || InboxIcon;
    const allowAction =
      it.permission ? can(it.permission.module, it.permission.action) : true;
    const showApprove = it.inline?.includes('approve') && allowAction && it.kind === 'plan_approval';
    const showReject = it.inline?.includes('reject') && allowAction && it.kind === 'plan_approval';
    const showComment = it.inline?.includes('comment');
    const isBusy = busyId === it.id;

    return (
      <Card key={it.id} className={cn('p-3 flex items-start gap-3 transition-opacity', isBusy && 'opacity-60')}>
        <Icon className="h-4 w-4 text-primary mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate">{it.title}</div>
          {it.subtitle && <div className="text-xs text-muted-foreground truncate">{it.subtitle}</div>}
          <div className="flex flex-wrap items-center gap-1 mt-1">
            {it.patientId && (
              <RelationalChip type="patient" id={it.patientId} label="Project" variant="outline" className="text-[10px] h-5" />
            )}
            {ENTITY_CHIP_MAP[it.entityType] && (
              <RelationalChip
                type={ENTITY_CHIP_MAP[it.entityType]}
                id={it.entityId}
                label={it.entityType.replace('_', ' ')}
                variant="outline"
                className="text-[10px] h-5"
              />
            )}
            <span className="text-[10px] text-muted-foreground ml-auto">
              {formatProjectDateTime(it.createdAt)}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {showApprove && (
            <Button size="sm" variant="default" className="h-7 text-xs" onClick={() => approvePlan(it)} disabled={isBusy}>
              {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <><CheckCircle2 className="h-3 w-3 mr-1" />Approve</>}
            </Button>
          )}
          {showReject && (
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => rejectPlan(it)} disabled={isBusy}>
              <XCircle className="h-3 w-3 mr-1" />Reject
            </Button>
          )}
          {showComment && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setCommentItem(it); setCommentText(''); }}>
              <MessageSquare className="h-3 w-3" />
            </Button>
          )}
          {it.link && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => openItem(it)} title="Open">
              <ExternalLink className="h-3 w-3" />
            </Button>
          )}
        </div>
      </Card>
    );
  };

  return (
    <>
      <Tabs value={tab} onValueChange={(v) => setTab(v as ActionTab)}>
        <TabsList className="w-full overflow-x-auto justify-start">
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id} className="text-xs gap-1.5">
              {t.label}
              {counts[t.id] > 0 && <Badge variant="secondary" className="h-4 px-1 text-[10px]">{counts[t.id]}</Badge>}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={tab} className="mt-3 space-y-2">
          {loading && <Card className="p-6 text-center text-xs text-muted-foreground"><Loader2 className="h-4 w-4 mx-auto animate-spin" /></Card>}
          {!loading && items.length === 0 && (
            <Card className="p-8 text-center text-xs text-muted-foreground">
              All clear — no pending {tab === 'all' ? 'items' : tab} for you.
            </Card>
          )}
          {items.map(renderItem)}
        </TabsContent>
      </Tabs>

      <Dialog open={!!commentItem} onOpenChange={(o) => { if (!o) { setCommentItem(null); setCommentText(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a comment</DialogTitle>
          </DialogHeader>
          <div className="text-xs text-muted-foreground mb-2">{commentItem?.title}</div>
          <Textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} rows={4} placeholder="Your comment…" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCommentItem(null)}>Cancel</Button>
            <Button onClick={submitComment} disabled={!commentText.trim() || busyId === commentItem?.id}>
              {busyId === commentItem?.id ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Post'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
