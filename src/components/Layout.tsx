import { lazy, Suspense } from 'react';
import { Outlet } from '@/lib/router-compat';
import Sidebar from '@/components/Sidebar';
import BottomNav from '@/components/BottomNav';
import ModuleAccentStrip from '@/components/ModuleAccentStrip';
import TabBar from '@/components/TabBar';
import RecentlyViewedStrip from '@/components/RecentlyViewedStrip';
import CaptureQueueBadge from '@/components/quick-capture/CaptureQueueBadge';
import RouteProgressBar from '@/components/RouteProgressBar';
import EmailFailureBanner from '@/components/EmailFailureBanner';
import { useAuth } from '@/hooks/useAuth';

// Heavy chrome: lazy-mount on first interaction.
// Note: MiniHubPill is now mounted by <FloatingDock /> in App.tsx (one source of truth).
const CommandPalette = lazy(() => import('@/components/CommandPalette'));

export default function Layout() {
  const { user } = useAuth();

  return (
    <div className="flex h-screen relative overflow-hidden">
      {/* Navigation is now as legible as a button press: any pending route shows a bar. */}
      <RouteProgressBar />
      {/* Desktop sidebar — owns its own data via react-query */}
      <div className="hidden md:block">
        <Sidebar />
      </div>

      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
      <EmailFailureBanner />
      <main className="min-w-0 flex-1 overflow-auto w-full relative pb-[calc(7rem+env(safe-area-inset-bottom)+var(--tabbar-h,0px))] md:pb-[calc(3rem+var(--tabbar-h,0px))]">
        <ModuleAccentStrip />
        {/* Recents pill row scrolls inline with content (was previously a top-level
            sibling that floated above all pages and overlapped CommandHub shortcuts). */}
        <RecentlyViewedStrip />
        <Outlet />
      </main>
      </div>
      <TabBar />

      {/* Mobile bottom nav */}
      <BottomNav />
      {user && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
      {/* Replays quick captures parked while offline. Renders nothing when the queue is empty. */}
      {user && <CaptureQueueBadge />}
    </div>
  );
}
