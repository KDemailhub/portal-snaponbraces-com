import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Monitor } from 'lucide-react';

/**
 * SessionGuard enforces single-session per user.
 * Uses BroadcastChannel (same device/browser) + Supabase Presence (cross-device).
 * When a newer session is detected, the older one is signed out.
 */
export default function SessionGuard({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const [showKicked, setShowKicked] = useState(false);
  const sessionId = useRef(crypto.randomUUID());
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  useEffect(() => {
    if (!user) return;

    // --- BroadcastChannel for same-browser tabs ---
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`session-guard-${user.id}`);
      // Announce this tab
      bc.postMessage({ type: 'new_session', sessionId: sessionId.current });

      bc.onmessage = (event) => {
        if (event.data?.type === 'new_session' && event.data.sessionId !== sessionId.current) {
          // A newer tab opened — kick this one
          setShowKicked(true);
        }
      };
    } catch {
      // BroadcastChannel not supported in some contexts
    }

    // --- Supabase Presence for cross-device ---
    const channel = supabase.channel(`session:${user.id}`, {
      config: { presence: { key: sessionId.current } },
    });

    channel
      .on('presence', { event: 'join' }, ({ key }) => {
        if (key !== sessionId.current) {
          setShowKicked(true);
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ session_id: sessionId.current, joined_at: new Date().toISOString() });
        }
      });

    channelRef.current = channel;

    return () => {
      bc?.close();
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const handleSignOut = async () => {
    setShowKicked(false);
    await signOut();
  };

  return (
    <>
      {children}
      <Dialog open={showKicked} onOpenChange={() => {}}>
        <DialogContent className="sm:max-w-sm" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Monitor className="w-4 h-4" /> Session Expired
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Your account has been signed in from another device or tab. To protect your data, only one active session is allowed at a time.
          </p>
          <DialogFooter>
            <Button size="sm" onClick={handleSignOut}>Sign Out</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
