/**
 * ConfirmDiffDialog — guard rail for AI-proposed mutations.
 *
 * Renders a side-by-side "current → proposed" diff for a typed payload,
 * runs Zod validation, and only resolves on explicit user click. Used by
 * any widget that lets the AI suggest writes (Phase 6 of the OS rollout).
 */
import { useMemo } from 'react';
import { z, type ZodTypeAny } from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, ShieldCheck } from 'lucide-react';

interface Props<T extends Record<string, unknown>> {
  open: boolean;
  title?: string;
  current: Partial<T> | null;
  proposed: T;
  schema: ZodTypeAny;
  reason?: string;
  onConfirm: (validated: T) => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDiffDialog<T extends Record<string, unknown>>({
  open, title = 'Confirm AI changes', current, proposed, schema, reason, onConfirm, onCancel,
}: Props<T>) {
  const validation = useMemo(() => {
    const r = schema.safeParse(proposed);
    return r.success
      ? { ok: true as const, data: r.data as T, errors: [] as string[] }
      : { ok: false as const, data: null, errors: r.error.errors.map(e => `${e.path.join('.') || 'root'}: ${e.message}`) };
  }, [proposed, schema]);

  const fields = useMemo(() => {
    const keys = new Set<string>([...Object.keys(current ?? {}), ...Object.keys(proposed ?? {})]);
    return [...keys].sort();
  }, [current, proposed]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {validation.ok
              ? <ShieldCheck className="h-4 w-4 text-primary" />
              : <AlertTriangle className="h-4 w-4 text-destructive" />}
            {title}
          </DialogTitle>
          <DialogDescription>
            {reason ?? 'Review the AI-proposed changes before applying. Nothing is written until you confirm.'}
          </DialogDescription>
        </DialogHeader>

        {!validation.ok && (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive space-y-1">
            <div className="font-medium">Validation failed — cannot apply:</div>
            {validation.errors.map((e, i) => <div key={i}>• {e}</div>)}
          </div>
        )}

        <div className="grid grid-cols-[140px_1fr_1fr] gap-2 text-xs max-h-[50vh] overflow-auto rounded-md border p-3 bg-muted/30">
          <div className="font-medium text-muted-foreground">Field</div>
          <div className="font-medium text-muted-foreground">Current</div>
          <div className="font-medium text-muted-foreground">Proposed</div>
          {fields.map((k) => {
            const a = (current as Record<string, unknown> | null)?.[k];
            const b = (proposed as Record<string, unknown>)[k];
            const changed = JSON.stringify(a) !== JSON.stringify(b);
            return (
              <>
                <div key={`k-${k}`} className="font-mono text-muted-foreground">{k}</div>
                <div key={`a-${k}`} className="font-mono break-all">{format(a)}</div>
                <div key={`b-${k}`} className={`font-mono break-all ${changed ? 'text-primary' : 'text-muted-foreground'}`}>
                  {format(b)} {changed && <Badge variant="outline" className="ml-1 text-[10px] py-0 h-4">changed</Badge>}
                </div>
              </>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button
            disabled={!validation.ok}
            onClick={() => validation.ok && onConfirm(validation.data!)}
          >
            Apply changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function format(v: unknown): string {
  if (v === undefined) return '—';
  if (v === null) return 'null';
  if (typeof v === 'string') return v.length > 80 ? v.slice(0, 77) + '…' : v;
  return JSON.stringify(v);
}

/** Helper schema: example reusable, e.g. for patient updates. */
export const PatientUpdateSchema = z.object({
  patient_name: z.string().min(1).max(200).optional(),
  patient_age: z.number().int().min(0).max(130).optional(),
  patient_sex: z.enum(['male', 'female', 'other']).optional(),
  contact_phone: z.string().max(40).optional(),
  contact_email: z.string().email().optional(),
});
