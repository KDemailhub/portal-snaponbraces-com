/**
 * Shows, before saving, that something with this exact name already exists —
 * and whether it is an organisation or a record. Warning only: it never
 * prevents the save.
 */
import { AlertTriangle } from 'lucide-react';
import type { NameCollision } from '@/lib/name-collision';

const KIND_WORD: Record<NameCollision['kind'], string> = {
  organisation: 'organisation',
  record: 'record',
};

export default function NameCollisionNotice({ matches }: { matches: NameCollision[] }) {
  if (matches.length === 0) return null;
  return (
    <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
      <div className="space-y-1">
        <p className="font-medium text-amber-700 dark:text-amber-400">
          This name is already in use{matches.length > 1 ? ` ${matches.length} times` : ''}
        </p>
        <ul className="space-y-0.5 text-muted-foreground">
          {matches.map((m) => (
            <li key={`${m.kind}-${m.id}`}>
              {m.name} — {KIND_WORD[m.kind]}
              {m.subtype ? ` (${m.subtype.replace(/_/g, ' ')})` : ''}
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">
          You can still continue — but if you meant the existing one, link to it instead of making a second copy.
        </p>
      </div>
    </div>
  );
}
