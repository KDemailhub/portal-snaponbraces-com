/**
 * QuickCaptureFAB — tiny floating "+" button anchored bottom-left (out of the way of
 * the existing right-side MiniHubPill). Opens the QuickCaptureSheet. Hidden on the
 * same routes that hide the search pill (auth, kiosk, public share routes).
 */
import { lazy, Suspense, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Plus, Inbox } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';
import { usePendingCaptureCount } from '@/hooks/useQuickCaptures';

const QuickCaptureSheet = lazy(() => import('./QuickCaptureSheet'));

const HIDDEN_PREFIXES = [
  '/auth', '/reset-password', '/aligner-confirm',
  '/journey/', '/report/', '/phase/', '/unsubscribe',
  '/email-unsubscribe', '/admin-activate', '/kiosk',
];

export default function QuickCaptureFAB() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data: count = 0 } = usePendingCaptureCount();

  const hidden = !user || HIDDEN_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p),
  );
  if (hidden) return null;

  return (
    <>
      <div className="fixed z-40 bottom-4 left-4 flex items-center gap-2">
        <Button
          onClick={() => setOpen(true)}
          aria-label="Quick Capture — jot a note, photo or teeth chart"
          className="rounded-full shadow-lg h-11 w-11 p-0 md:h-10 md:w-auto md:px-4 md:gap-2"
          size="sm"
        >
          <Plus className="h-4 w-4" />
          <span className="hidden md:inline text-sm">Capture</span>
        </Button>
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
      </div>
      <Suspense fallback={null}>
        {open && <QuickCaptureSheet open={open} onOpenChange={setOpen} />}
      </Suspense>
    </>
  );
}
