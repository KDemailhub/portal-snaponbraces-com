/**
 * View-as (impersonation) — platform admin only, read-only by default.
 *
 * The identity is BORROWED, never assumed: the auth session stays the admin's,
 * so every database call is still made as the admin and every audit row records
 * both identities ("X acting as Y"). Nothing is persisted, so a view-as session
 * cannot leak into a normal session — closing the tab ends it.
 */
import { createContext, useContext, useState, ReactNode, useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import { startViewAs, endViewAs } from '@/lib/impersonation';
import { setViewAsSession } from '@/lib/impersonation-session';
import { useAuth } from './useAuth';

interface ImpersonationContextType {
  sessionId: string | null;
  impersonatedUserId: string | null;
  impersonatedUserName: string | null;
  impersonatedRole: string | null;
  isImpersonating: boolean;
  /** false = read-only session; writes must be opted into deliberately. */
  writesEnabled: boolean;
  /** True while a read-only session is active: refuse every mutating action. */
  readOnly: boolean;
  startImpersonation: (userId: string, displayName?: string, role?: string, allowWrites?: boolean) => Promise<void>;
  /** Re-opens the session with writes allowed; logged distinctly. */
  allowWrites: () => Promise<void>;
  stopImpersonation: () => void;
}

const ImpersonationContext = createContext<ImpersonationContextType>({
  sessionId: null,
  impersonatedUserId: null,
  impersonatedUserName: null,
  impersonatedRole: null,
  isImpersonating: false,
  writesEnabled: false,
  readOnly: false,
  startImpersonation: async () => {},
  allowWrites: async () => {},
  stopImpersonation: () => {},
});

export function ImpersonationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [impersonatedUserId, setImpersonatedUserId] = useState<string | null>(null);
  const [impersonatedUserName, setImpersonatedUserName] = useState<string | null>(null);
  const [impersonatedRole, setImpersonatedRole] = useState<string | null>(null);
  const [writesEnabled, setWritesEnabled] = useState(false);

  const clear = useCallback(() => {
    setSessionId(null);
    setImpersonatedUserId(null);
    setImpersonatedUserName(null);
    setImpersonatedRole(null);
    setWritesEnabled(false);
    setViewAsSession(null);
  }, []);

  const begin = useCallback(async (userId: string, allowWritesNow: boolean) => {
    // SECURITY: the display name and role are NEVER taken from the caller.
    // impersonation_start verifies the caller is a platform admin, refuses a
    // target who is also a platform admin, refuses self, and returns the
    // target's canonical role.
    const data = await startViewAs(userId, allowWritesNow);
    setSessionId(data.session_id);
    setImpersonatedUserId(data.target_user_id);
    setImpersonatedUserName(data.target_display_name);
    setImpersonatedRole(data.target_role);
    setWritesEnabled(!!data.writes_enabled);
    setViewAsSession({
      sessionId: data.session_id,
      adminUserId: user?.id ?? '',
      targetUserId: data.target_user_id,
      targetName: data.target_display_name,
      targetRole: data.target_role,
      writesEnabled: !!data.writes_enabled,
    });
    return data;
  }, [user?.id]);

  const startImpersonation = useCallback(async (userId: string, _displayName?: string, _role?: string, allowWritesNow = false) => {
    try {
      await begin(userId, allowWritesNow);
    } catch (e) {
      clear();
      toast.error((e as Error).message || 'View-as denied');
    }
  }, [begin, clear]);

  const allowWrites = useCallback(async () => {
    if (!impersonatedUserId) return;
    try {
      await begin(impersonatedUserId, true);
      toast.warning('Writes enabled for this view-as session — every change is logged as you acting as them.');
    } catch (e) {
      toast.error((e as Error).message || 'Could not enable writes');
    }
  }, [begin, impersonatedUserId]);

  const stopImpersonation = useCallback(() => {
    const id = sessionId;
    clear();
    if (id) void endViewAs(id, 'exited').catch(() => { /* session already closed */ });
  }, [sessionId, clear]);

  // Signing out, or any change of the real identity, ends the session instantly.
  useEffect(() => {
    if (!user && sessionId) {
      clear();
      void endViewAs(sessionId, 'signed_out').catch(() => {});
    }
  }, [user, sessionId, clear]);

  return (
    <ImpersonationContext.Provider value={{
      sessionId,
      impersonatedUserId,
      impersonatedUserName,
      impersonatedRole,
      isImpersonating: !!impersonatedUserId,
      writesEnabled,
      readOnly: !!impersonatedUserId && !writesEnabled,
      startImpersonation,
      allowWrites,
      stopImpersonation,
    }}>
      {children}
    </ImpersonationContext.Provider>
  );
}

export function useImpersonation() {
  return useContext(ImpersonationContext);
}
