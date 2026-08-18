/**
 * WorkspaceSetupBanner — navigation honesty on the older standalone screens.
 *
 * /settings, /team, /admin/roles and /admin/identity are now tabs of Workspace
 * Setup. The deep links still work, so instead of redirecting we say where the
 * screen lives. Hidden when the page is rendered INSIDE Workspace Setup, where
 * the message would be circular.
 */
import { Link, useLocation } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { ArrowRight, Compass } from 'lucide-react';

export default function WorkspaceSetupBanner({ tab, label }: { tab: string; label: string }) {
  const location = useLocation();
  if (location.pathname.startsWith('/workspace-setup')) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
      <Compass className="h-4 w-4 text-muted-foreground" />
      <span className="text-muted-foreground">
        This screen also lives in Workspace Setup as <span className="font-medium text-foreground">{label}</span>,
        alongside organisations, people and access.
      </span>
      <Button asChild size="sm" variant="outline" className="ml-auto gap-1">
        <Link to={`/workspace-setup?tab=${tab}`}>
          Open in Workspace Setup <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </Button>
    </div>
  );
}