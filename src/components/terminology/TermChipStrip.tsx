/**
 * TermChipStrip — renders accepted preset tags as small removable chips.
 * Visual: matches existing TagSelector / Badge palette so it disappears
 * into the surrounding UI.
 */
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { PresetTag } from '@/lib/terminology';

interface Props {
  tags: PresetTag[];
  onRemove?: (tag: PresetTag, index: number) => void;
  readOnly?: boolean;
  className?: string;
  empty?: React.ReactNode;
}

export default function TermChipStrip({ tags, onRemove, readOnly, className, empty }: Props) {
  if (!tags || tags.length === 0) return empty ? <>{empty}</> : null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className ?? ''}`}>
      {tags.map((t, i) => (
        <Badge key={`${t.preset_id}-${i}`} variant="secondary" className="text-xs gap-1 pl-2 pr-1.5 py-0.5">
          <span title={t.code ?? undefined}>{t.label}</span>
          {!readOnly && onRemove && (
            <button
              type="button"
              onClick={() => onRemove(t, i)}
              aria-label={`Remove ${t.label}`}
              className="rounded-full hover:bg-muted-foreground/20 p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </Badge>
      ))}
    </div>
  );
}