import { lazy, Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from '@/components/Sidebar';
import BottomNav from '@/components/BottomNav';
import { useAuth } from '@/hooks/useAuth';

// Heavy chrome: lazy-mount on first interaction
const CommandPalette = lazy(() => import('@/components/CommandPalette'));
const MiniHubPill = lazy(() => import('@/components/MiniHubPill'));

export default function Layout() {
  const { user } = useAuth();

  return (
    <div className="flex h-screen relative overflow-hidden">
      {/* Desktop sidebar — owns its own data via react-query */}
      <div className="hidden md:block">
        <Sidebar />
      </div>

      <main className="flex-1 overflow-auto w-full relative pb-16 md:pb-0">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <BottomNav />
      {user && (
        <Suspense fallback={null}>
          <CommandPalette />
          <MiniHubPill />
        </Suspense>
      )}
    </div>
  );
}
