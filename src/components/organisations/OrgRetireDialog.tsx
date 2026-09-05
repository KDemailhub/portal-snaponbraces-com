/**
 * Retire an organisation — the impact is named before anything happens.
 *
 * Reads public.organisation_delete_preview (read-only) and offers only what the
 * database will actually allow:
 *   - permanent removal ONLY when the preview says there is no real history;
 *   - archive as the non-destructive alternative (history kept, nothing new can
 *     be created under it);
 *   - the default platform organisation is refused outright.
 * The commit calls public.retire_organisation, which re-evaluates the same
 * predicates inside the transaction and writes an audit row — the warning shown
 * here and the decision taken there cannot drift apart.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { Archive, ArchiveRestore, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

export type RetireTarget = { id: string; name: string; archived: boolean };

type Preview = {
  org_id: string; org_name: string; kind: string; is_default: boolean; archived_at: string | null;
  people: number; entities: number; entity_names: string[];
  circles: number; circle_members: number; circle_resources: number;
  rate_cards: number; settlement_terms: number; invites: number;
  modules: number; claim_types: number; tools: number; knowledge_documents: number;
  projects: number; clinical_notes: number; invoices: number; receipts: number;
  real_dependants: number; can_hard_delete: boolean; can_archive: boolean;
  refusal_reason: string | null;
};

const LINES: Array<[keyof Preview, string]> = [
  ['people', 'People'],
  ['entities', 'Records (clinics, labs, doctors, vendors)'],
  ['circles', 'Circles'],
  ['circle_members', 'Circle members'],
  ['circle_resources', 'Circle resources'],
  ['rate_cards', 'Rate cards'],
  ['settlement_terms', 'Settlement terms'],
  ['invites', 'Invites'],
  ['tools', 'Tools'],
  ['knowledge_documents', 'Knowledge documents'],
  ['projects', 'Projects'],
  ['clinical_notes', 'Clinical notes'],
  ['invoices', 'Invoices'],
  ['receipts', 'Receipts'],
  ['modules', 'Module settings (created automatically)'],
  ['claim_types', 'Claim types (created automatically)'],
];

export default function OrgRetireDialog({
  target, onClose, onDone,
}: { target: RetireTarget | null; onClose: () => void; onDone: (mode: 'archive' | 'restore' | 'delete') => void }) {
  const [loading, setLoading] = useState(false);
  const [p, setP] = useState<Preview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const guard = useSubmitGuard();

  const load = useCallback(async () => {
    if (!target) return;
    setLoading(true); setFailed(null); setP(null); setReason(''); setConfirmName('');
    const { data, error } = await supabase.rpc('organisation_delete_preview', { _org: target.id } as never);
    if (error) setFailed(error.message);
    else setP(data as unknown as Preview);
    setLoading(false);
  }, [target]);

  useEffect(() => { void load(); }, [load]);

  const act = (mode: 'archive' | 'restore' | 'delete') =>
    guard.run(async () => {
      try {
        const { error } = await supabase.rpc('retire_organisation', {
          _org: target!.id, _mode: mode, _reason: reason || null,
        } as never);
        if (error) { toast.error(error.message); return; }
        toast.success(
          mode === 'delete' ? `"${target!.name}" removed permanently`
          : mode === 'archive' ? `"${target!.name}" archived — history kept, nothing new can be added`
          : `"${target!.name}" restored`,
        );
        onDone(mode);
        onClose();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Nothing was changed.');
      }
    });

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TriangleAlert className="h-4 w-4 text-destructive" />
            Retire "{target?.name}"?
          </DialogTitle>
          <DialogDescription>
            Everything held under this organisation is listed below. Nothing happens until you choose an action.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2"><Skeleton className="h-6 w-full" /><Skeleton className="h-32 w-full" /></div>
        ) : failed ? (
          <Alert variant="destructive"><AlertDescription>{failed}</AlertDescription></Alert>
        ) : p ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-md border divide-y">
              {LINES.filter(([k]) => Number(p[k]) > 0).map(([k, label]) => (
                <div key={k as string} className="flex items-center justify-between px-3 py-1.5">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-medium">{String(p[k])}</span>
                </div>
              ))}
              {p.real_dependants === 0 && (
                <div className="px-3 py-2 text-muted-foreground">
                  No people, records, Circles, projects or money — only the settings created automatically when it was made.
                </div>
              )}
            </div>

            {p.entity_names.length > 0 && (
              <p className="text-xs text-muted-foreground">Records: {p.entity_names.join(', ')}</p>
            )}

            {p.refusal_reason && (
              <Alert>
                <AlertDescription>
                  {p.refusal_reason}
                  {p.can_archive && ' Archiving keeps every record and report intact, hides it from working lists, and blocks anything new being added under it.'}
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="retire-reason">Reason (recorded in the audit trail)</Label>
              <Input id="retire-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. created by mistake" />
            </div>

            {p.can_hard_delete && !p.archived_at && (
              <div className="space-y-1.5">
                <Label htmlFor="retire-confirm">Type the name to permanently remove it</Label>
                <Input id="retire-confirm" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={p.org_name} />
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {p && p.archived_at ? (
            <SubmitButton busy={guard.busy} onClick={() => act('restore')} className="gap-1">
              <ArchiveRestore className="h-4 w-4" /> Restore
            </SubmitButton>
          ) : (
            <>
              {p?.can_archive && (
                <SubmitButton busy={guard.busy} variant="secondary" onClick={() => act('archive')} className="gap-1">
                  <Archive className="h-4 w-4" /> Archive
                </SubmitButton>
              )}
              {p?.can_hard_delete && (
                <SubmitButton
                  busy={guard.busy}
                  variant="destructive"
                  disabled={confirmName.trim() !== p.org_name}
                  onClick={() => act('delete')}
                >
                  Remove permanently
                </SubmitButton>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
