/**
 * FloatingDock — single bottom-right tools surface.
 *
 * Mobile: one Capture FAB + a small "tools" toggle. Tapping the toggle
 * reveals Scan QR / Find / Command / Help in a vertical stack so nothing
 * overlaps the bottom nav or content.
 *
 * Desktop: full vertical stack always visible (room to spare).
 *
 * MiniHubPill (Quick Find) is rendered desktop-only; on mobile the same
 * action lives inside this dock as "Find".
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Plus, Inbox, Sparkles, HelpCircle, QrCode, Search, MoreHorizontal, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePendingCaptureCount } from '@/hooks/useQuickCaptures';
import { cn } from '@/lib/utils';
import { targetHintForPath } from '@/lib/route-target-hint';
import { ROLE_DEFAULT_CAPTURE } from '@/lib/role-modules';
import { useFabRegistryState } from '@/hooks/useFabRegistry';

const MiniHubPill = lazy(() => import('@/components/MiniHubPill'));
const QuickCaptureSheet = lazy(() => import('./quick-capture/QuickCaptureSheet'));
const VisualGuidePane = lazy(() => import('@/components/VisualGuidePane'));
const ScanQRButton = lazy(() => import('@/components/ScanQRButton'));

const HIDDEN_PREFIXES = [
  '/auth', '/reset-password', '/aligner-confirm',
  '/journey/', '/report/', '/phase/', '/unsubscribe',
  '/email-unsubscribe', '/admin-activate', '/kiosk',
];

export default function FloatingDock() {
  const { user } = useAuth();
  const { isPatient, role } = useRole();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureOverride, setCaptureOverride] = useState<{
    targetHint?: string;
    lockedPatient?: { id: string; patient_name: string } | null;
  } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { data: count = 0 } = usePendingCaptureCount();
  // Touch registry so renders react when contextual FABs (mobile) appear/disappear.
  useFabRegistryState();

  useEffect(() => {
    const openScan = () => setScanOpen(true);
    const openCapture = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { targetHint?: string; lockedPatient?: { id: string; patient_name: string } | null }
        | undefined;
      setCaptureOverride(detail ?? null);
      setCaptureOpen(true);
    };
    window.addEventListener('lov:open-scan-qr', openScan);
    window.addEventListener('lov:open-quick-capture', openCapture as EventListener);
    return () => {
      window.removeEventListener('lov:open-scan-qr', openScan);
      window.removeEventListener('lov:open-quick-capture', openCapture as EventListener);
    };
  }, []);



  const hidden = !user || isPatient || HIDDEN_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p),
  );
  if (hidden) return null;

  const toolBtn = (icon: React.ReactNode, label: string, onClick: () => void) => (
    <Button
      variant="outline"
      size="icon"
      className="rounded-full h-10 w-10 shadow-md backdrop-blur-xl bg-card/95 border-border/60"
      onClick={() => { onClick(); setExpanded(false); }}
      aria-label={label}
      title={label}
    >
      {icon}
    </Button>
  );

  return (
    <>
      {/* Quick Find pill — desktop only. Mobile users get "Find" inside the dock. */}
      <div className="hidden md:block">
        <Suspense fallback={null}>
          <MiniHubPill className="!bottom-[calc(var(--tabbar-h,0px)+72px)] !right-4" />
        </Suspense>
      </div>

      <div
        className="fixed right-3 md:right-4 z-30 flex flex-col items-end gap-2 pointer-events-none bottom-[calc(var(--tabbar-h,0px)+72px)] md:bottom-[calc(var(--tabbar-h,0px)+12px)]"
      >
        <div
          className={cn(
            'pointer-events-auto flex flex-col items-end gap-2 transition-all duration-200',
            // Desktop: always visible
            'md:opacity-100 md:translate-y-0 md:pointer-events-auto',
            // Mobile: visible only when expanded
            expanded ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none md:!pointer-events-auto md:!opacity-100 md:!translate-y-0',
          )}
        >
          {toolBtn(<Search className="h-4 w-4" />, 'Find — search projects, pages & actions (⌘K)', () => window.dispatchEvent(new CustomEvent('lov:open-quick-nav')))}
          {toolBtn(<QrCode className="h-4 w-4" />, 'Scan QR', () => setScanOpen(true))}
          {toolBtn(<Sparkles className="h-4 w-4" />, 'Command Center', () => navigate('/command'))}
          {toolBtn(<HelpCircle className="h-4 w-4" />, 'Help', () => setHelpOpen(true))}
        </div>

        {/* Primary row: inbox badge + capture FAB + mobile tools toggle */}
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
          {/* Mobile-only tools toggle */}
          <Button
            variant="outline"
            size="icon"
            className="md:hidden rounded-full h-10 w-10 shadow-md backdrop-blur-xl bg-card/95 border-border/60"
            onClick={() => setExpanded((e) => !e)}
            aria-label={expanded ? 'Close tools' : 'Open tools'}
            aria-expanded={expanded}
          >
            {expanded ? <X className="h-4 w-4" /> : <MoreHorizontal className="h-4 w-4" />}
          </Button>
          <Button
            onClick={() => setCaptureOpen(true)}
            aria-label="Quick Capture — voice, photo, doc or note"
            className="rounded-full shadow-lg h-12 w-12 p-0"
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>

      <Suspense fallback={null}>
        {captureOpen && (() => {
          const hint = captureOverride?.targetHint ?? targetHintForPath(pathname) ?? (role ? ROLE_DEFAULT_CAPTURE[role] : undefined);
          const locked = captureOverride?.lockedPatient ?? null;
          return (
            <QuickCaptureSheet
              open={captureOpen}
              onOpenChange={(v) => {
                setCaptureOpen(v);
                if (!v) setCaptureOverride(null);
              }}
              mode={locked ? 'snap' : (hint ? 'contextual' : 'global')}
              targetHint={hint}
              lockedPatient={locked}
            />
          );
        })()}
        {helpOpen && (
          <VisualGuidePane open={helpOpen} onOpenChange={setHelpOpen} currentRoute={pathname} />
        )}
        {scanOpen && <ScanQRButton open={scanOpen} onOpenChange={setScanOpen} />}
      </Suspense>
    </>
  );
}
