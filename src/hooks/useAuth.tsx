import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { teardownOfflineCache } from '@/lib/offline-cache';
import { deviceSessionId } from '@/lib/device-session';
import { attachDeviceHeader } from '@/lib/device-header';

// Before any data call is made, so database-side actions can record which
// device acted. No-op on the server and harmless if storage is unavailable.
attachDeviceHeader();

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string, displayName?: string, timezone?: string, country?: string) => Promise<{ error: any }>;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);

      // Pre-registration gate for all sign-ins (covers Google OAuth redirect
      // callback, which the button-side check in Auth.tsx never reaches). If
      // the signed-in user has no profile row, force-sign-out. Deferred to a
      // separate task to avoid deadlocking the Supabase auth callback.
      if (event === 'SIGNED_IN' && session?.user) {
        const userId = session.user.id;
        setTimeout(async () => {
          try {
            const [{ data: profile }, { data: role }] = await Promise.all([
              supabase.from('profiles').select('user_id').eq('user_id', userId).maybeSingle(),
              supabase.from('user_roles').select('user_id').eq('user_id', userId).limit(1).maybeSingle(),
            ]);
            // Registered = has a profile row OR an assigned role. Admin
            // bootstraps only create user_roles, so checking profiles alone
            // would lock out the root admin.
            if (!profile && !role) {
              await teardownOfflineCache();
              await supabase.auth.signOut();
              toast.error('Account not registered. Please contact your administrator.');
            }
          } catch {
            // Fail-open: if the check itself errors, keep the session. Profile
            // RLS misconfig should not lock out legitimate users.
          }
        }, 0);
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signUp = async (email: string, password: string, displayName?: string, timezone?: string, country?: string) => {
    // Server-side gate re-check: refuse early if signups are disabled, so the user gets
    // a friendly message instead of a generic auth.users trigger error.
    try {
      const { data: flag } = await supabase
        .from('app_feature_flags')
        .select('enabled')
        .eq('name', 'signups_enabled')
        .maybeSingle();
      if (flag && flag.enabled === false) {
        return { error: { message: 'Sign-up is disabled. Contact your administrator to be invited.' } };
      }
    } catch {
      // If the flag check fails (offline/network), fall through — the auth.users trigger
      // is the authoritative server-side gate and will block disallowed signups anyway.
    }

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: displayName || email,
          timezone: timezone || 'Asia/Kolkata',
          country: country || null,
        },
        emailRedirectTo: window.location.origin,
      },
    });
    return { error };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signOut = async () => {
    // Drop THIS device's record first, while we still have a session to do it
    // with. Otherwise the row lingers and the next sign-in on another machine
    // is told about a device that is no longer there.
    try {
      const { data } = await supabase.auth.getUser();
      const id = deviceSessionId();
      if (data.user && id) {
        await supabase.from('active_sessions').delete()
          .eq('user_id', data.user.id)
          .eq('session_id', id);
      }
    } catch {
      // Never block a sign-out on housekeeping; the row expires on its own.
    }
    // Teardown BEFORE the auth call: a sign-out must not leave readable PHI
    // snapshots behind even if the network call to Supabase fails.
    await teardownOfflineCache();
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
