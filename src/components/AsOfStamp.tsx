/**
 * AsOfStamp — the only signal a reader gets that they are looking at a device
 * copy rather than live data. Always render it when a screen falls back to an
 * offline snapshot.
 */
import { CloudOff } from 'lucide-react';
import { formatDateTime } from '@/lib/utils';
import { cn } from '@/lib/utils';

interface Props {
  asOf: string | null;
  /** Optional extra note, e.g. "may have changed since". */
  note?: string;
  className?: string;
}

export default function AsOfStamp({ asOf, note, className }: Props) {
  if (!asOf) return null;
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground',
        className,
      )}
      role="status"
    >
      <CloudOff className="h-3.5 w-3.5 shrink-0" />
      <span>
        Offline copy — shown as of {formatDateTime(asOf)}.
        {note ? ` ${note}` : ' It may have changed since.'}
      </span>
    </div>
  );
}
