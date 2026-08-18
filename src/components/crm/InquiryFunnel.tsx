/**
 * InquiryFunnel — case_requests stage funnel for CRM/Sales.
 *
 * Renders a horizontal funnel bar (draft → submitted → in_review → converted)
 * with counts and conversion %. Counts are scoped by RLS: staff roles see an
 * inquiry only when it is their own, when its project is accessible, or when it
 * names a clinic / doctor / lab they can read (`can_read_entity`). Platform
 * admins see all. Hidden entirely when the viewer lacks `crm.view`.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { TrendingUp } from 'lucide-react';

const STAGES: Array<{ key: string; label: string; statuses: string[] }> = [
  { key: 'draft',     label: 'Draft',     statuses: ['draft'] },
  { key: 'submitted', label: 'Submitted', statuses: ['submitted', 'pending'] },
  { key: 'review',    label: 'In review', statuses: ['in_review', 'reviewing', 'accepted'] },
  { key: 'converted', label: 'Converted', statuses: ['converted', 'completed'] },
];

const TONES = [
  'bg-muted text-muted-foreground-foreground border-border',
  'bg-info/15 text-info border-info/30',
  'bg-warning/15 text-warning border-warning/30',
  'bg-success/15 text-success border-success/30',
];

export default function InquiryFunnel() {
  const { can, loading: permLoading } = usePermissions();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const canView = can('crm', 'view');

  useEffect(() => {
    if (permLoading || !canView) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('case_requests')
        .select('status')
        .eq('is_deleted', false);
      if (cancelled) return;
      if (error) {
        setCounts({});
        setLoading(false);
        return;
      }
      const next: Record<string, number> = {};
      for (const row of (data ?? []) as Array<{ status: string | null }>) {
        const stage = STAGES.find((s) => s.statuses.includes((row.status ?? '').toLowerCase()));
        const key = stage?.key ?? 'draft';
        next[key] = (next[key] ?? 0) + 1;
      }
      setCounts(next);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [permLoading, canView]);

  if (permLoading || !canView) return null;

  const total = STAGES.reduce((sum, s) => sum + (counts[s.key] ?? 0), 0);
  const max = Math.max(1, ...STAGES.map((s) => counts[s.key] ?? 0));

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-1.5">
          <TrendingUp className="h-3.5 w-3.5 text-muted-foreground" /> Inquiry funnel
          <span className="ml-auto text-xs font-normal text-muted-foreground">{total} total</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">
            {STAGES.map((s) => <Skeleton key={s.key} className="h-8 w-full" />)}
          </div>
        ) : total === 0 ? (
          <p className="text-xs text-muted-foreground py-3">No case requests yet.</p>
        ) : (
          <div className="space-y-1.5">
            {STAGES.map((stage, i) => {
              const count = counts[stage.key] ?? 0;
              const widthPct = Math.max(8, Math.round((count / max) * 100));
              const convPct = total > 0 ? Math.round((count / total) * 100) : 0;
              return (
                <div key={stage.key} className="flex items-center gap-2">
                  <div className="w-20 shrink-0 text-xs text-muted-foreground">{stage.label}</div>
                  <div className="flex-1 relative h-7">
                    <div
                      className={`h-full rounded-md border ${TONES[i]} flex items-center px-2 text-xs font-medium transition-all`}
                      style={{ width: `${widthPct}%` }}
                    >
                      {count}
                    </div>
                  </div>
                  <div className="w-10 shrink-0 text-right text-[10px] text-muted-foreground">{convPct}%</div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-2 text-[10px] text-muted-foreground/70">
          Scoped to the clinics, doctors and labs you can see · live counts
        </p>
      </CardContent>
    </Card>
  );
}