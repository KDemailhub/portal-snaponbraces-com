/**
 * CephToolGate — limits the Ceph-VTO module to logins that hold the tool.
 *
 * The gate is presentation only: it reflects `can_use_tool('ceph-vto')`. The
 * data itself stays protected by RLS on `ceph_analyses`, so removing the gate
 * would not expose anything — it exists so the module can be switched off for
 * roles that should not see it at all.
 */
import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Loader2, Lock } from 'lucide-react';
import { useToolAccess } from '@/hooks/useToolAccess';

export default function CephToolGate({ children }: { children: ReactNode }) {
  const { allowed, loading } = useToolAccess('ceph-vto');

  if (loading) {
    return (
      <div className="p-6 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" /> Checking your access…
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="p-4 md:p-6">
        <Card>
          <CardContent className="p-8 text-center space-y-2">
            <Lock className="w-6 h-6 mx-auto text-muted-foreground" />
            <p className="text-sm font-medium">Ceph-VTO is not enabled for your login.</p>
            <p className="text-sm text-muted-foreground">
              Ask an administrator to grant you the Ceph-VTO tool — it is assigned in Admin → Tools,
              by role, by category or to you directly.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
