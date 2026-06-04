import { createContext, useContext, useState, ReactNode, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface ImpersonationContextType {
  impersonatedUserId: string | null;
  impersonatedUserName: string | null;
  impersonatedRole: string | null;
  isImpersonating: boolean;
  startImpersonation: (userId: string, displayName: string, role: string) => Promise<void>;
  stopImpersonation: () => void;
}

const ImpersonationContext = createContext<ImpersonationContextType>({
  impersonatedUserId: null,
  impersonatedUserName: null,
  impersonatedRole: null,
  isImpersonating: false,
  startImpersonation: async () => {},
  stopImpersonation: () => {},
});

export function ImpersonationProvider({ children }: { children: ReactNode }) {
  const [impersonatedUserId, setImpersonatedUserId] = useState<string | null>(null);
  const [impersonatedUserName, setImpersonatedUserName] = useState<string | null>(null);
  const [impersonatedRole, setImpersonatedRole] = useState<string | null>(null);

  const startImpersonation = useCallback(async (userId: string, _displayName: string, _role: string) => {
    // SECURITY: never trust the displayName/role passed from client code.
    // The edge function (a) verifies the caller is admin server-side,
    // (b) writes an audit row, and (c) returns the target user's canonical
    // role. This blocks self-promotion via console / non-admin perms.
    try {
      const { data, error } = await supabase.functions.invoke('impersonate-start', {
        body: { target_user_id: userId },
      });
      if (error || !data?.ok) {
        toast.error(data?.error || error?.message || 'Impersonation denied');
        return;
      }
      setImpersonatedUserId(data.target_user_id);
      setImpersonatedUserName(data.target_display_name);
      setImpersonatedRole(data.target_role);
    } catch (e) {
      toast.error((e as Error).message || 'Impersonation failed');
    }
  }, []);

  const stopImpersonation = useCallback(() => {
    setImpersonatedUserId(null);
    setImpersonatedUserName(null);
    setImpersonatedRole(null);
  }, []);

  return (
    <ImpersonationContext.Provider value={{
      impersonatedUserId,
      impersonatedUserName,
      impersonatedRole,
      isImpersonating: !!impersonatedUserId,
      startImpersonation,
      stopImpersonation,
    }}>
      {children}
    </ImpersonationContext.Provider>
  );
}

export function useImpersonation() {
  return useContext(ImpersonationContext);
}
