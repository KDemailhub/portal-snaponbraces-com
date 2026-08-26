/**
 * CephReportPanel — publishing a ceph analysis into an existing treatment plan.
 *
 * There is deliberately no fourth sharing mechanism. A report becomes shareable
 * by living in a `plan_sections` row on a treatment plan, and it is shared
 * through that plan's existing `share_token`.
 *
 * Rules (stated, not discovered):
 *  - Publishing snapshots the CURRENT state into an immutable HTML asset.
 *  - The draft is NOT frozen; autosave keeps writing to the analysis.
 *  - Republishing uploads a NEW asset and repoints the SAME plan section,
 *    keeping the same share token, so a link already sent stays valid.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Copy, ExternalLink, Eye, Loader2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { setPlanShareToken } from '@/services/treatment-plans';
import { SHARE_BASE_URL } from '@/lib/share-utils';
import { buildReportHtml, type ReportInput } from '@/lib/ceph/report';

const SECTION_TYPE = 'cephalometric';

interface PlanOption {
  id: string; plan_name: string | null; status: string | null; share_token: string | null;
  phase_id: string; phase_name: string;
}


interface Props {
  analysisId: string;
  patientId: string;
  planId: string | null;
  publishedAt: string | null;
  report: ReportInput;
  onPublished: (planId: string, publishedAt: string) => void;
}

export default function CephReportPanel({
  analysisId, patientId, planId, publishedAt, report, onPublished,
}: Props) {
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string>(planId || '');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: phases } = await supabase
      .from('phases').select('id, phase_name').eq('patient_id', patientId).eq('is_deleted', false).limit(100);
    const ids = (phases || []).map((p) => p.id);
    if (!ids.length) { setPlans([]); setLoading(false); return; }
    const phaseName: Record<string, string> = {};
    (phases || []).forEach((p) => { phaseName[p.id] = p.phase_name; });
    const { data, error } = await supabase
      .from('treatment_plans')
      .select('id, plan_name, status, share_token, phase_id')
      .in('phase_id', ids)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) toast.error(error.message);
    setPlans(((data || []) as { id: string; plan_name: string | null; status: string | null; share_token: string | null; phase_id: string }[])
      .map((p) => ({ ...p, phase_name: phaseName[p.phase_id] || 'Phase' })));
    setLoading(false);
  }, [patientId]);


  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (planId) setSelected(planId); }, [planId]);

  const html = () => buildReportHtml(report);

  const preview = () => {
    const w = window.open('', '_blank');
    if (!w) { toast.error('Your browser blocked the preview window.'); return; }
    w.document.write(html());
    w.document.close();
  };

  const publish = async () => {
    if (!selected) { toast.error('Choose the treatment plan this report belongs to.'); return; }
    setBusy(true);
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = new File([html()], `ceph-report-${stamp}.html`, { type: 'text/html' });
      const up = await uploadAsset(file, {
        context: 'plan',
        caseId: patientId,
        folder: `plans/${selected}/${SECTION_TYPE}`,
        tags: ['ceph-report', `analysis:${analysisId}`],
        category: 'document',
      });
      if (!up?.asset_id) throw new Error('The report file could not be stored.');
      await linkAssetTo(up.asset_id, 'plan', selected);

      const payload = {
        htmlDoc: up.file_url,
        analysis_id: analysisId,
        published_at: new Date().toISOString(),
        title: report.title,
      };

      const { data: existing } = await supabase
        .from('plan_sections')
        .select('id, data_json')
        .eq('plan_id', selected)
        .eq('section_type', SECTION_TYPE)
        .limit(50);
      const mine = (existing || []).find(
        (s) => (s.data_json as Record<string, unknown> | null)?.analysis_id === analysisId,
      );

      if (mine) {
        const { error } = await supabase
          .from('plan_sections').update({ data_json: payload as never, caption: report.title }).eq('id', mine.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('plan_sections').insert({
          plan_id: selected,
          section_type: SECTION_TYPE,
          caption: report.title,
          data_json: payload as never,
          sort_order: (existing?.length || 0) + 1,
        } as never);
        if (error) throw error;
      }

      // Reuse the plan's share token; mint one only if the plan has none.
      const plan = plans.find((p) => p.id === selected);
      let token = plan?.share_token || null;
      if (!token) {
        token = crypto.randomUUID();
        await setPlanShareToken(selected, token);
        setPlans((ps) => ps.map((p) => (p.id === selected ? { ...p, share_token: token } : p)));
      }

      const now = new Date().toISOString();
      const { error: aErr } = await supabase
        .from('ceph_analyses')
        .update({ plan_id: selected, status: 'published', published_at: now })
        .eq('id', analysisId);
      if (aErr) throw aErr;

      onPublished(selected, now);
      await navigator.clipboard.writeText(`${SHARE_BASE_URL}/report/${token}`).catch(() => undefined);
      toast.success(mine ? 'Report republished — the existing share link still works.' : 'Report published and share link copied.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Publishing failed.');
    } finally {
      setBusy(false);
    }
  };

  const token = plans.find((p) => p.id === (planId || selected))?.share_token || null;
  const shareUrl = token ? `${SHARE_BASE_URL}/report/${token}` : null;
  const publishedPlan = planId ? plans.find((p) => p.id === planId) : undefined;
  const chosen = plans.find((p) => p.id === selected);
  const planLabel = (p: PlanOption) =>
    `${p.plan_name || 'Untitled plan'} · ${p.phase_name}${p.status ? ` · ${p.status}` : ''}`;

  return (
    <div className="space-y-4">
      {/* What is about to be published — named, not implied. */}
      <div className="rounded-md border bg-muted/40 p-3 space-y-1">
        <p className="text-sm font-medium">{report.title || 'Cephalometric analysis'}</p>
        <p className="text-xs text-muted-foreground">
          {report.patientName || 'Project'} ·{' '}
          {report.mmPerPx
            ? `calibrated at ${report.mmPerPx.toFixed(4)} mm/px`
            : 'uncalibrated — millimetre parameters are omitted from the report'}
        </p>
        {publishedAt && (
          <p className="text-xs text-muted-foreground">
            Published {new Date(publishedAt).toLocaleString('en-GB')}
            {publishedPlan ? ` into ${planLabel(publishedPlan)}` : ''}
            {shareUrl ? ' — the link below is live.' : ''}
          </p>
        )}
      </div>

      <div className="space-y-1">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground">Treatment plan</Label>
        {loading ? (
          <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading plans…</p>
        ) : !plans.length ? (
          <p className="text-sm text-muted-foreground">
            This project has no treatment plan yet. Create a plan on the project first — a ceph report is shared as part of a plan,
            not as a separate link.
          </p>
        ) : (
          <Select value={selected} onValueChange={setSelected}>
            <SelectTrigger className="h-9"><SelectValue placeholder="Select a plan" /></SelectTrigger>
            <SelectContent>
              {plans.map((p) => (
                <SelectItem key={p.id} value={p.id}>{planLabel(p)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {chosen && (
          <p className="text-xs text-muted-foreground">
            Publishing writes the single cephalometric section belonging to <b>this</b> analysis on{' '}
            <b>{chosen.plan_name || 'Untitled plan'}</b> ({chosen.phase_name}), replacing that section's earlier copy and leaving
            every other section untouched. It is shared on{' '}
            {chosen.share_token ? "that plan's existing share link, which stays the same" : 'a share link minted for that plan on first publish'}.
          </p>
        )}
      </div>



      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={preview}>
          <Eye className="w-3.5 h-3.5 mr-1" /> Preview report
        </Button>
        <Button size="sm" onClick={() => void publish()} disabled={busy || !selected}>
          {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5 mr-1" />}
          {publishedAt ? 'Republish' : 'Publish to plan'}
        </Button>
        {shareUrl && (
          <>
            <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard.writeText(shareUrl); toast.success('Share link copied.'); }}>
              <Copy className="w-3.5 h-3.5 mr-1" /> Copy share link
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <a href={shareUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1" /> Open</a>
            </Button>
          </>
        )}
        {publishedAt && <Badge variant="secondary">published {new Date(publishedAt).toLocaleString('en-GB')}</Badge>}
      </div>

      <p className="text-[11px] text-muted-foreground">
        Publishing stores a fixed copy of the report as it reads now. Your draft stays editable and keeps autosaving —
        republish when you want the shared copy to catch up. Republishing keeps the same link.
      </p>
    </div>
  );
}
