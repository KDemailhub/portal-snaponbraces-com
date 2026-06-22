/**
 * GlobalNetwork — workspace-wide relational map. Renders the new
 * force-directed graph (INEO-Connect style). The legacy radial-rings
 * implementation lives at `./GlobalNetworkLegacy.tsx` and is re-exported
 * by `./GlobalNetworkRadial.tsx` for opt-in comparison.
 */
import { Network as NetworkIcon } from 'lucide-react';
import WorkspaceForceGraph from '@/components/network/WorkspaceForceGraph';

export default function GlobalNetwork() {
  return (
    <div className="mx-auto max-w-[1240px] p-4 md:p-6 space-y-4">
      <header className="space-y-1">
        <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
          <NetworkIcon className="h-3.5 w-3.5" /> Workspace Network
        </div>
        <h1 className="text-2xl font-semibold">Everything, connected</h1>
        <p className="text-sm text-muted-foreground">
          One living map of your projects, people, production and money. Drag nodes,
          double-click to pin, click to preview, shift-click to open.
        </p>
      </header>
      <WorkspaceForceGraph />
    </div>
  );
}