import { createContext, useContext, useState, ReactNode, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';

interface ImpersonationContextType {
  impersonatedUserId: string | null;
  impersonatedUserName: string | null;
  impersonatedRole: string | null;
  isImpersonating: boolean;
  startImpersonation: (userId: string, displayName: string, role: string) => void;
  stopImpersonation: () => void;
}

const ImpersonationContext = createContext<ImpersonationContextType>({
  impersonatedUserId: null,
  impersonatedUserName: null,
  impersonatedRole: null,
  isImpersonating: false,
  startImpersonation: () => {},
  stopImpersonation: () => {},
});

export function ImpersonationProvider({ children }: { children: ReactNode }) {
  const [impersonatedUserId, setImpersonatedUserId] = useState<string | null>(null);
  const [impersonatedUserName, setImpersonatedUserName] = useState<string | null>(null);
  const [impersonatedRole, setImpersonatedRole] = useState<string | null>(null);

  const startImpersonation = useCallback((userId: string, displayName: string, role: string) => {
    setImpersonatedUserId(userId);
    setImpersonatedUserName(displayName);
    setImpersonatedRole(role);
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
