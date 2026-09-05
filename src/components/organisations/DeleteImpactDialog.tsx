/**
 * DeleteImpactDialog — nothing is deleted before the consequence is named.
 *
 * Reads public.entity_delete_preview / public.circle_delete_preview (read-only)
 * and shows, in order:
 *   1. what is DELETED OUTRIGHT — the rate card and the settlement terms, each
 *      named on its own line, never folded into a general "in use" sentence,
 *   2. what LOSES ITS LINK — projects, invoices, cases, appointments, vendor
 *      orders,
 *   3. who LOSES ACCESS, with the number of projects they see today,
 *   4. the alternatives: rename, merge, archive.
 *
 * Presentation only: the confirm button calls the caller's existing delete
 * path, unchanged.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { CircleSlash, Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

type RateCard = { id: string; name: string; layer: string | null; claim_type: string | null; is_active: boolean | null };
type Terms = { id: string; share_model: string | null; flat_percent: number | null; payout_cycle: string | null; is_active: boolean | null };
type Person = { user_id: string; label: string; projects_now: number };

type EntityPreview = {
  entity_id: string; entity_name: string; entity_type: string;
  projects: number; invoices: number; cases: number; appointments: number; vendor_orders: number;
  rate_cards: RateCard[]; settlement_terms: Terms[];
  contribution_claims: number; credit_lots: number;
  circles: Array<{ id: string; name: string }>;
  people_losing_access: Person[]; memberships: number;
};

type CirclePreview = {
  circle_id: string; circle_name: string; members: number; resources: number;
  people_losing_access: Person[];
};

export type DeleteTarget =
  | { kind: 'entity'; id: string; label: string }
  | { kind: 'circle'; id: string; label: string };

export default function DeleteImpactDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: DeleteTarget | null;
  onClose: () => void;
  /** The caller's existing delete. Only runs after an explicit confirmation. */
  onConfirm: () => Promise<void> | void;
}) {
  const [loading, setLoading] = useState(false);
  const [entity, setEntity] = useState<EntityPreview | null>(null);
  const [circle, setCircle] = useState<CirclePreview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const guard = useSubmitGuard();

  const load = useCallback(async () => {
    if (!target) return;
    setLoading(true); setFailed(null); setEntity(null); setCircle(null);
    if (target.kind === 'entity') {
      const { data, error } = await supabase.rpc('entity_delete_preview', { _entity: target.id } as never);
      if (error) setFailed(error.message);
      else setEntity(data as unknown as EntityPreview);
    } else {
      const { data, error } = await supabase.rpc('circle_delete_preview', { _circle: target.id } as never);
      if (error) setFailed(error.message);
      else setCircle(data as unknown as CirclePreview);
    }
    setLoading(false);
  }, [target]);

  useEffect(() => { void load(); }, [load]);

  const confirm = () =>
    guard.run(async () => {
      await onConfirm();
      onClose();
    }).catch((e: any) => toast.error(e?.message ?? 'Could not delete'));

  const money = (entity?.rate_cards.length ?? 0) + (entity?.settlement_terms.length ?? 0);
  const unlinked = entity
    ? entity.projects + entity.invoices + entity.cases + entity.appointments + entity.vendor_orders
    : 0;
  const losers = entity?.people_losing_access ?? circle?.people_losing_access ?? [];

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TriangleAlert className="h-4 w-4 text-destructive" />
            Delete {target?.kind === 'circle' ? 'Circle' : 'record'} "{target?.label}"?
          </DialogTitle>
          <DialogDescription>
            This is what goes with it. Nothing happens until you confirm below.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2"><Skeleton className="h-6 w-full" /><Skeleton className="h-24 w-full" /></div>
        ) : failed ? (
          <Alert variant="destructive"><AlertDescription>{failed}</AlertDescription></Alert>
        ) : (
          <div className="space-y-4 text-sm">
            {/* 1. Deleted outright — money records, named. */}
            {entity && money > 0 && (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 space-y-2">
                <div className="font-medium text-destructive">Deleted outright, not just unlinked</div>
                {entity.rate_cards.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2">
                    <span>Rate card <span className="font-medium">{r.name}</span>{r.claim_type ? ` · ${r.claim_type}` : ''}</span>
                    <Badge variant={r.is_active ? 'destructive' : 'outline'}>{r.is_active ? 'active' : 'inactive'}</Badge>
                  </div>
                ))}
                {entity.settlement_terms.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2">
                    <span>
                      Settlement terms{' '}
                      <span className="font-medium">
                        {t.share_model || 'terms'}{t.flat_percent != null ? ` ${t.flat_percent}%` : ''}
                      </span>
                      {t.payout_cycle ? ` · paid ${t.payout_cycle}` : ''}
                    </span>
                    <Badge variant={t.is_active ? 'destructive' : 'outline'}>{t.is_active ? 'active' : 'inactive'}</Badge>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">
                  These are money rules. Deleting them changes what is owed on future work — past invoices keep their own figures.
                </p>
              </div>
            )}

            {/* 2. Loses its link. */}
            {entity && unlinked > 0 && (
              <div className="rounded-md border p-3 space-y-1">
                <div className="font-medium">Keeps existing, but loses its link to this record</div>
                <ul className="text-muted-foreground">
                  {entity.projects > 0 && <li>{entity.projects} project{entity.projects === 1 ? '' : 's'}</li>}
                  {entity.invoices > 0 && <li>{entity.invoices} invoice{entity.invoices === 1 ? '' : 's'}</li>}
                  {entity.cases > 0 && <li>{entity.cases} case request{entity.cases === 1 ? '' : 's'}</li>}
                  {entity.appointments > 0 && <li>{entity.appointments} appointment{entity.appointments === 1 ? '' : 's'}</li>}
                  {entity.vendor_orders > 0 && <li>{entity.vendor_orders} vendor order{entity.vendor_orders === 1 ? '' : 's'}</li>}
                  {entity.contribution_claims > 0 && <li>{entity.contribution_claims} contribution claim(s)</li>}
                  {entity.credit_lots > 0 && <li>{entity.credit_lots} credit lot(s)</li>}
                </ul>
              </div>
            )}

            {circle && (
              <div className="rounded-md border p-3">
                <div className="font-medium">{circle.members} member{circle.members === 1 ? '' : 's'} · {circle.resources} shared item{circle.resources === 1 ? '' : 's'}</div>
                <p className="text-xs text-muted-foreground">Retiring hides the Circle. Nothing is erased and it can be brought back.</p>
              </div>
            )}

            {/* 3. Loses access. */}
            <div className="rounded-md border p-3">
              <div className="font-medium">
                {losers.length === 0 ? 'Nobody loses access' : `${losers.length} person(s) lose access through this`}
              </div>
              {losers.map((p) => (
                <div key={p.user_id} className="flex items-center justify-between text-muted-foreground">
                  <span>{p.label}</span>
                  <span>sees {p.projects_now} project{p.projects_now === 1 ? '' : 's'} today</span>
                </div>
              ))}
              {entity && entity.memberships > 0 && (
                <p className="text-xs text-muted-foreground mt-1">{entity.memberships} membership row(s) point at this record.</p>
              )}
            </div>

            {/* 4. Alternatives. */}
            {entity && (money > 0 || unlinked > 0 || losers.length > 0) && (
              <Alert>
                <AlertDescription className="text-xs">
                  Alternatives that keep the history intact: <strong>rename</strong> it (access is by record, not name, so
                  renaming breaks nothing), <strong>move its work</strong> onto another record first, or simply leave it in
                  place unused.
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={guard.busy}>Keep it</Button>
          <SubmitButton
            busy={guard.busy}
            stage={guard.stage}
            variant="destructive"
            disabled={loading || !!failed}
            onClick={confirm}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CircleSlash className="mr-1.5 h-4 w-4" />}
            Delete anyway
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
