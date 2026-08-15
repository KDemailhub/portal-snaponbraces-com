/**
 * EntityCircleBackfillPanel — the one-off catch-up run that gives existing
 * clinic / doctor / lab / company records a Circle.
 *
 * Preview first, always. Nothing is written until Apply, and Apply writes
 * exactly what Preview showed.
 *
 * The third section is a REPORT, not a fix. People whose access grants them
 * zero projects are surfaced here because nothing else surfaces them — but a
 * Circle hands out tools and knowledge documents, never projects, so they will
 * still see zero projects afterwards. Saying otherwise would be worse than not
 * listing them at all.
 */
import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { AlertTriangle, CircleDot, UserPlus, Eye } from 'lucide-react';

type PreviewRow = {
  section: 'circle_to_create' | 'member_to_add' | 'zero_project_assignment';
  subject: string;
  entity_name: string;
  entity_type: string | null;
  note: string;
};

const SECTIONS: { key: PreviewRow['section']; title: string; icon: typeof CircleDot; blurb: string }[] = [
  { key: 'circle_to_create', title: 'Circles that would be created', icon: CircleDot, blurb: 'One per record that does not have one yet.' },
  { key: 'member_to_add', title: 'People that would be added', icon: UserPlus, blurb: 'Taken from who is linked to the record today.' },
  {
    key: 'zero_project_assignment',
    title: 'People who can see zero projects',
    icon: AlertTriangle,
    blurb:
      'Their link to the record is fine — the record simply has no projects attached. A Circle does NOT fix this: a Circle hands out tools and knowledge documents, not projects. They will still see zero projects after this run. Listed here for you to decide.',
  },
];

export default function EntityCircleBackfillPanel({ onApplied }: { onApplied?: () => void }) {
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const previewGuard = useSubmitGuard();
  const applyGuard = useSubmitGuard();

  const preview = () =>
    previewGuard.run(async () => {
      const { data, error } = await supabase.rpc('entity_circle_backfill_preview');
      if (error) { toast.error(error.message); return; }
      setRows((data as PreviewRow[]) ?? []);
    });

  const apply = () =>
    applyGuard.run(async () => {
      const { data, error } = await supabase.rpc('entity_circle_backfill');
      if (error) { toast.error(error.message); return; }
      const r = (data ?? {}) as { circles_created?: number; members_added?: number };
      toast.success(`${r.circles_created ?? 0} Circle(s) created, ${r.members_added ?? 0} membership(s) added.`);
      onApplied?.();
      await preview();
    });

  const count = (k: PreviewRow['section']) => (rows ?? []).filter((r) => r.section === k).length;

  return (
    <div className="space-y-3 rounded border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium">Catch-up for existing records</div>
          <p className="text-[11px] text-muted-foreground">
            Gives records that predate this feature a Circle of their own. Preview first — nothing is written until you
            apply, and applying does exactly what the preview lists.
          </p>
        </div>
        <SubmitButton variant="outline" busy={previewGuard.busy} onClick={preview}>
          <Eye className="mr-1.5 h-3.5 w-3.5" /> Preview
        </SubmitButton>
        <SubmitButton
          busy={applyGuard.busy}
          disabled={!rows || count('circle_to_create') + count('member_to_add') === 0}
          onClick={apply}
        >
          Apply
        </SubmitButton>
      </div>

      {rows === null ? null : rows.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">Nothing to do — every record already has what it needs.</p>
      ) : (
        <div className="space-y-3">
          {SECTIONS.map(({ key, title, icon: Icon, blurb }) => {
            const items = rows.filter((r) => r.section === key);
            if (!items.length) return null;
            const warn = key === 'zero_project_assignment';
            return (
              <div key={key} className={`rounded border p-2.5 ${warn ? 'border-destructive/40 bg-destructive/5' : ''}`}>
                <div className="flex items-center gap-2 text-xs font-medium">
                  <Icon className={`h-3.5 w-3.5 ${warn ? 'text-destructive' : 'text-muted-foreground'}`} />
                  {title}
                  <Badge variant={warn ? 'destructive' : 'secondary'} className="px-1.5 py-0 text-[10px]">{items.length}</Badge>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{blurb}</p>
                <ul className="mt-2 space-y-1">
                  {items.map((r, i) => (
                    <li key={`${key}-${i}`} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {r.subject && r.subject !== r.entity_name && (
                        <>
                          <span className="font-medium">{r.subject}</span>
                          <span className="text-muted-foreground">·</span>
                        </>
                      )}
                      <span className={r.subject === r.entity_name ? 'font-medium' : undefined}>{r.entity_name}</span>
                      {r.entity_type && (
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px] capitalize">{r.entity_type}</Badge>
                      )}
                    </li>
                  ))}
                </ul>
                {warn && (
                  <p className="mt-2 text-[11px] font-medium text-destructive">
                    Applying this run will not change anything for the people above.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
