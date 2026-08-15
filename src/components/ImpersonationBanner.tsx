import { useImpersonation } from '@/hooks/useImpersonation';
import { X, Eye, Lock, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Unmissable while a view-as session is open. States the borrowed identity, the
 * mode (read-only or writes allowed) and offers the only two exits.
 */
export default function ImpersonationBanner() {
  const { isImpersonating, impersonatedUserName, impersonatedRole, writesEnabled, allowWrites, stopImpersonation } =
    useImpersonation();

  if (!isImpersonating) return null;

  return (
    <div
      role="status"
      className={
        'fixed top-0 left-0 right-0 z-[100] px-4 py-2 flex flex-wrap items-center justify-center gap-3 text-sm font-medium shadow-md ' +
        (writesEnabled ? 'bg-destructive text-destructive-foreground' : 'bg-warning text-warning-foreground')
      }
    >
      <Eye className="w-4 h-4" />
      <span>
        Viewing as <strong>{impersonatedUserName}</strong> ({impersonatedRole}) — you are still signed in as
        yourself, and everything you do is logged as you acting as them.
      </span>
      <span className="inline-flex items-center gap-1 rounded-full border border-current/40 px-2 py-0.5 text-xs">
        {writesEnabled ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
        {writesEnabled ? 'Writes allowed' : 'Read-only'}
      </span>
      {!writesEnabled && (
        <Button
          size="sm"
          variant="secondary"
          className="h-6 px-2 text-xs"
          onClick={() => void allowWrites()}
          title="Opt this session into writes — logged distinctly"
        >
          Allow writes
        </Button>
      )}
      <Button size="sm" variant="secondary" className="h-6 px-2 text-xs gap-1" onClick={stopImpersonation}>
        <X className="w-3 h-3" /> Exit
      </Button>
    </div>
  );
}
