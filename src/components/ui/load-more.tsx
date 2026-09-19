import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Shared "show more" control for lists that read a capped number of rows.
 * Keeps a limit in state; the button only appears when the last read filled
 * the cap, which means there may be older rows beyond it.
 */
export function usePagedLimit(step = 100) {
  const [limit, setLimit] = useState(step);
  const showMore = useCallback(() => setLimit((l) => l + step), [step]);
  const reset = useCallback(() => setLimit(step), [step]);
  return { limit, step, showMore, reset };
}

export function LoadMoreBar({
  loaded,
  limit,
  onMore,
  label = 'records',
  loading,
}: {
  loaded: number;
  limit: number;
  onMore: () => void;
  label?: string;
  loading?: boolean;
}) {
  if (loaded < limit) {
    return loaded > 0 ? (
      <p className="py-3 text-center text-xs text-muted-foreground">
        All {loaded} {label} shown
      </p>
    ) : null;
  }
  return (
    <div className="flex flex-col items-center gap-1 py-3">
      <Button variant="outline" size="sm" onClick={onMore} disabled={loading}>
        {loading ? 'Loading…' : 'Load more'}
      </Button>
      <p className="text-xs text-muted-foreground">
        Showing the most recent {loaded} {label}
      </p>
    </div>
  );
}
