/**
 * CaptureCard — single Quick Capture entry rendered in the inbox.
 * Shows text, teeth count, attachments thumbnail strip, labels, age,
 * and per-card actions (Attach, Archive, Delete).
 */
import { useState, lazy, Suspense } from 'react';
import { Archive, Trash2, Link as LinkIcon, Calendar, User as UserIcon, Tag, Sparkles, CheckCircle2, Copy } from 'lucide-react';
import { toast } from 'sonner';

import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import type { QuickCapture } from '@/hooks/useQuickCaptures';
import { formatDate } from '@/lib/utils';
import { SignedImage, SignedLink } from '@/components/SignedImage';

const AICaptureReviewDialog = lazy(() => import('./AICaptureReviewDialog'));

interface CaptureCardProps {
  capture: QuickCapture;
  selected?: boolean;
  onToggleSelect?: () => void;
  onAttach: () => void;
  onArchive: () => void;
  onDelete: () => void;
  ownerLabel?: string | null;
  /** Called after a review was applied, so the list can refresh. */
  onApplied?: () => void;
}

export default function CaptureCard({ capture, selected, onToggleSelect, onAttach, onArchive, onDelete, ownerLabel, onApplied }: CaptureCardProps) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const [engine, setEngine] = useState<'rule' | 'ai'>('rule');

  const teethArr = Array.isArray(capture.teeth) ? (capture.teeth as { teeth?: string[] }[]) : [];
  const teethCount = teethArr.reduce((acc, s) => acc + (s.teeth?.length ?? 0), 0);
  const atts = capture.quick_capture_attachments ?? [];
  const appliedKeys = Object.keys(capture.applied_blocks ?? {});
  const bookingUrl = (capture.applied_outputs as { booking_url?: string } | null)?.booking_url;


  return (
    <Card className="border-border/60">
      <CardContent className="p-3 space-y-2">
        <div className="flex items-start gap-2">
          {onToggleSelect && (
            <Checkbox checked={!!selected} onCheckedChange={onToggleSelect} className="mt-1" aria-label="Select capture" />
          )}
          <div className="flex-1 min-w-0">
            {capture.body_text ? (
              <p className="text-sm whitespace-pre-wrap leading-snug">{capture.body_text}</p>
            ) : (
              <p className="text-xs text-muted-foreground italic">No text</p>
            )}

            {atts.length > 0 && (
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {atts.slice(0, 4).map((a) => {
                  const isImg = (a.file_type ?? '').startsWith('image/');
                  return (
                    <SignedLink
                      key={a.id} href={a.file_url}
                      className="block rounded border overflow-hidden bg-muted/40 h-16"
                      title={a.file_name ?? 'attachment'}
                    >
                      {isImg ? (
                        <SignedImage src={a.file_url} alt={a.file_name ?? 'attachment'} loading="lazy" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[9px] text-muted-foreground p-1 text-center break-all">
                          {a.file_name ?? a.file_type ?? 'file'}
                        </div>
                      )}
                    </SignedLink>
                  );
                })}
                {atts.length > 4 && (
                  <div className="rounded border bg-muted/40 h-16 flex items-center justify-center text-[10px] text-muted-foreground">
                    +{atts.length - 4} more
                  </div>
                )}
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{formatDate(capture.created_at)}</span>
              {teethCount > 0 && <Badge variant="outline" className="h-4 text-[9px] px-1.5">{teethCount} teeth</Badge>}
              {appliedKeys.length > 0 && (
                <Badge className="h-4 text-[9px] px-1.5 gap-0.5"><CheckCircle2 className="h-2.5 w-2.5" />Applied · {appliedKeys.length}</Badge>
              )}

              {capture.labels?.map((l) => (
                <Badge key={l} variant="secondary" className="h-4 text-[9px] px-1.5 gap-0.5"><Tag className="h-2.5 w-2.5" />{l}</Badge>
              ))}
              {ownerLabel && (
                <span className="inline-flex items-center gap-1"><UserIcon className="h-3 w-3" />{ownerLabel}</span>
              )}
            </div>
          </div>
        </div>

        {bookingUrl && (
          <div className="rounded-md border border-primary/40 bg-primary/5 p-2 space-y-1">
            <p className="text-[11px] font-medium">Follow-up booking link</p>
            <p className="text-[10px] break-all text-muted-foreground">{bookingUrl}</p>
            <Button
              size="sm" variant="outline" className="h-6 text-[10px] gap-1"
              onClick={() => { void navigator.clipboard?.writeText(bookingUrl); toast.success('Link copied'); }}
            >
              <Copy className="h-3 w-3" /> Copy link
            </Button>
          </div>
        )}

        <div className="flex items-center justify-end gap-1 pt-1 border-t flex-wrap">
          <Button
            size="sm" variant="outline" className="h-7 text-xs gap-1"
            onClick={() => { setEngine('rule'); setReviewOpen(true); }}
            title="Review — checks this capture using your clinic's own words. No AI credits used."
          >
            <Sparkles className="h-3 w-3" /> {appliedKeys.length ? 'Open review' : 'Review'}
          </Button>

          <Button
            size="sm" variant="ghost" className="h-7 text-xs gap-1"
            onClick={() => { setEngine('ai'); setReviewOpen(true); }}
            title="Deep AI read — uses AI credits"
          >
            AI
          </Button>
          <Button size="sm" variant="default" className="h-7 text-xs gap-1" onClick={onAttach}>
            <LinkIcon className="h-3 w-3" /> Attach to…
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={onArchive}>
            <Archive className="h-3 w-3" /> Archive
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs gap-1 text-destructive hover:text-destructive" onClick={onDelete}>
            <Trash2 className="h-3 w-3" /> Delete
          </Button>
        </div>
      </CardContent>
      {reviewOpen && (
        <Suspense fallback={null}>
          <AICaptureReviewDialog open={reviewOpen} onOpenChange={setReviewOpen} capture={capture} onApplied={() => onApplied?.()} engine={engine} />
        </Suspense>
      )}

    </Card>
  );
}
