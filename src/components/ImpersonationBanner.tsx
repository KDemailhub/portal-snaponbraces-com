import { useImpersonation } from '@/hooks/useImpersonation';
import { X, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ImpersonationBanner() {
  const { isImpersonating, impersonatedUserName, impersonatedRole, stopImpersonation } = useImpersonation();

  if (!isImpersonating) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] bg-warning text-warning-foreground px-4 py-2 flex items-center justify-center gap-3 text-sm font-medium shadow-md">
      <Eye className="w-4 h-4" />
      <span>Viewing as <strong>{impersonatedUserName}</strong> ({impersonatedRole})</span>
      <Button size="sm" variant="secondary" className="h-6 px-2 text-xs gap-1" onClick={stopImpersonation}>
        <X className="w-3 h-3" /> Exit
      </Button>
    </div>
  );
}
