import { useEffect, useState } from 'react';
import { UserCog, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { useImpersonation } from '@/hooks/useImpersonation';
import { toast } from 'sonner';

interface DemoUser {
  user_id: string;
  display_name: string | null;
  email: string | null;
  role: string;
}

/**
 * Admin-only one-click role switcher.
 * Uses the existing impersonation system to assume any seeded demo user's perspective.
 * Demo users follow the *.demo@kdx.test convention seeded by seed-demo-users.
 */
export default function RoleSwitcher() {
  const { isAdmin } = useRole();
  const { isImpersonating, impersonatedUserName, startImpersonation, stopImpersonation } =
    useImpersonation();
  const [users, setUsers] = useState<DemoUser[]>([]);
  const [loaded, setLoaded] = useState(false);

  // Load demo users on demand (first dropdown open)
  const load = async () => {
    if (loaded) return;
    const { data: profiles } = await supabase
      .from('profiles')
      .select('user_id, display_name, email')
      .like('email', '%.demo@kdx.test')
      .order('email')
      .limit(200);
    if (!profiles?.length) {
      setLoaded(true);
      return;
    }
    const ids = profiles.map((p) => p.user_id);
    const { data: roles } = await supabase
      .from('user_roles')
      .select('user_id, role')
      .in('user_id', ids)
      .limit(500);
    const roleMap = new Map((roles || []).map((r) => [r.user_id, r.role]));
    setUsers(
      profiles.map((p) => ({
        user_id: p.user_id,
        display_name: p.display_name || p.email,
        email: p.email,
        role: roleMap.get(p.user_id) || 'user',
      }))
    );
    setLoaded(true);
  };

  // Hide entirely for non-admins (and don't show while impersonating someone else,
  // since the ImpersonationBanner already exposes "Stop").
  if (!isAdmin && !isImpersonating) return null;

  if (isImpersonating) {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          stopImpersonation();
          toast.success('Returned to admin');
        }}
        className="h-8 gap-1 text-xs"
        title={`Viewing as ${impersonatedUserName}`}
      >
        <X className="w-3 h-3" />
        <span className="hidden sm:inline">Exit {impersonatedUserName}</span>
      </Button>
    );
  }

  return (
    <DropdownMenu onOpenChange={(o) => o && load()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" title="Switch role (demo)">
          <UserCog className="w-4 h-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 max-h-96 overflow-y-auto">
        <DropdownMenuLabel className="text-xs">View as demo user</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!loaded ? (
          <div className="px-2 py-3 text-xs text-muted-foreground text-center">Loading…</div>
        ) : users.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground text-center">
            No demo users yet.
            <br />
            Run "Seed demo users" in CRM Hub.
          </div>
        ) : (
          users.map((u) => (
            <DropdownMenuItem
              key={u.user_id}
              onClick={() => {
                startImpersonation(u.user_id, u.display_name || u.email || 'User', u.role);
                toast.success(`Now viewing as ${u.display_name || u.email} (${u.role})`);
              }}
              className="flex flex-col items-start gap-0.5 cursor-pointer"
            >
              <span className="text-xs font-medium">{u.display_name}</span>
              <span className="text-[10px] text-muted-foreground capitalize">{u.role}</span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
