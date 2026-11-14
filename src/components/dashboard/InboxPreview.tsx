/**
 * InboxPreview — top items from useInbox with deep-links.
 */
import { Link } from '@/lib/router-compat';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Inbox as InboxIcon, ArrowRight } from 'lucide-react';
import { useInbox } from '@/hooks/useInbox';
import { formatDate } from '@/lib/utils';
import { useOpenLink } from '@/hooks/useOpenLink';

export default function InboxPreview({ limit = 5 }: { limit?: number }) {
  const { data: items = [], isLoading } = useInbox(20);
  const top = items.slice(0, limit);
  // A row this role cannot open stays visible but does not link into a refusal.
  const { openLink, canOpen } = useOpenLink();
  return (
    <Card>
      <CardHeader className="pb-2 flex-row items-center justify-between">
        <CardTitle className="text-sm flex items-center gap-2">
          <InboxIcon className="w-4 h-4" /> My To-Do
          {items.length > 0 && <Badge variant="secondary" className="text-[10px]">{items.length}</Badge>}
        </CardTitle>
        <Button asChild variant="ghost" size="sm" className="text-xs">
          <Link to="/inbox">View all <ArrowRight className="w-3 h-3 ml-1" /></Link>
        </Button>
      </CardHeader>
      <CardContent className="pt-0">
        {isLoading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : top.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4 text-center">You're all caught up 🎉</p>
        ) : (
          <ul className="divide-y">
            {top.map((it) => (
              <li key={`${it.source}:${it.ref_id}`} className="py-2">
                <button
                  type="button"
                  onClick={() => openLink(it.link)}
                  className={`block w-full text-left rounded px-2 -mx-2 py-1 ${canOpen(it.link) ? 'hover:bg-accent/50' : 'cursor-default'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium truncate">{it.title}</span>
                    <Badge
                      variant="outline"
                      className={
                        it.severity === 'critical' ? 'text-destructive border-destructive/50' :
                        it.severity === 'warning' ? 'text-warning border-warning/30' : ''
                      }
                    >
                      {it.severity === 'critical' ? 'urgent' : it.severity === 'warning' ? 'needs attention' : it.severity}
                    </Badge>
                  </div>
                  {it.detail && <p className="text-[11px] text-muted-foreground truncate">{it.detail}</p>}
                  {it.due_at && <p className="text-[10px] text-muted-foreground">Due {formatDate(it.due_at)}</p>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
