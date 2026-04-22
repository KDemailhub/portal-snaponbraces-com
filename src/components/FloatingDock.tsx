/**
 * FloatingDock — single bottom-right column that stacks every persistent
 * floating tool: Quick Find pill, Quick Capture FAB, Inbox badge, and a
 * tiny Command Center shortcut. Replaces the previous bottom-left/bottom-right
 * split (which fought with mobile BottomNav).
 *
 * Hidden on auth/kiosk/public-share routes (same allow-list as the legacy FAB).
 */
import { lazy, Suspense, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Plus, Inbox, Sparkles } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePendingCaptureCount } from '@/hooks/useQuickCaptures';

const MiniHubPill = lazy(() => import('@/components/MiniHubPill'));
const QuickCaptureSheet = lazy(() => import('./quick-capture/QuickCaptureSheet'));

const HIDDEN_PREFIXES = [
  '/auth', '/reset-password', '/aligner-confirm',
  '/journey/', '/report/', '/phase/', '/unsubscribe',
  '/email-unsubscribe', '/admin-activate', '/kiosk',
];

export default function FloatingDock() {
  const { user } = useAuth();
  const { isPatient } = useRole();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [captureOpen, setCaptureOpen] = useState(false);
  const { data: count = 0 } = usePendingCaptureCount();

  const hidden = !user || HIDDEN_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p),
  );
  if (hidden) return null;

  return (
    <>
      {/* Bottom-right dock. Lifted above BottomNav on mobile (bottom-20),
          pinned at bottom-4 on desktop. */}
      <div className="fixed right-3 md:right-4 bottom-20 md:bottom-4 z-40 flex flex-col items-end gap-2 pointer-events-none">
        {/* 1. Quick Find pill (its own positioning is inside; we wrap to keep stack order) */}
        <div className="pointer-events-auto">
          <Suspense fallback={null}>
            <MiniHubPill embedded />
          </Suspense>
        </div>

        {/* 2. Quick Capture "+" — primary action, prominent */}
        <div className="pointer-events-auto flex items-center gap-2">
          {count > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full shadow-md h-9 gap-1.5 backdrop-blur-xl bg-card/90 border-border/60"
              onClick={() => navigate('/inbox')}
              aria-label={`${count} pending captures — open inbox`}
            >
              <Inbox className="h-3.5 w-3.5" />
              <Badge variant="destructive" className="text-[10px] h-4 px-1">{count}</Badge>
            </Button>
          )}
          <Button
            onClick={() => setCaptureOpen(true)}
            aria-label="Quick Capture — jot a note, photo or teeth chart"
            className="rounded-full shadow-lg h-11 w-11 p-0"
            size="sm"
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>

        {/* 3. Command Center shortcut — only for non-patient roles */}
        {!isPatient && (
          <div className="pointer-events-auto">
            <Button
              variant="outline"
              size="icon"
              className="rounded-full h-9 w-9 shadow-md backdrop-blur-xl bg-card/90 border-border/60"
              onClick={() => navigate('/command')}
              aria-label="Open Command Center"
              title="Command Center"
            >
              <Sparkles className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        {captureOpen && <QuickCaptureSheet open={captureOpen} onOpenChange={setCaptureOpen} />}
      </Suspense>
    </>
  );
}
