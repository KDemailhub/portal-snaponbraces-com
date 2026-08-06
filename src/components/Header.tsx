import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from '@/lib/router-compat';
import { useQuery } from '@tanstack/react-query';
import { LogOut, User, Search, MoreHorizontal, HelpCircle } from 'lucide-react';

const VisualGuidePane = lazy(() => import('@/components/VisualGuidePane'));
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import SnaponLogo from '@/components/SnaponLogo';
import { useAuth } from '@/hooks/useAuth';
import ThemeToggle from '@/components/ThemeToggle';
import NotificationBell from '@/components/NotificationBell';
import RoleSwitcher from '@/components/RoleSwitcher';
import { supabase } from '@/integrations/supabase/client';

interface HeaderProps {
  title?: string;
  children?: React.ReactNode;
  leftActions?: React.ReactNode;
}

interface QuickNavItem {
  id: string;
  label: string;
  sub: string;
  url: string;
}

export default function Header({ title, children, leftActions }: HeaderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { signOut, user } = useAuth();
  const [showQuickNav, setShowQuickNav] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const quickNavRef = useRef<HTMLDivElement>(null);

  // Compact-on-scroll: shrink header from 56px → 40px once the main scroller
  // passes ~24px. Publishes --header-h on <html> so the TabBar can stick
  // directly underneath without a gap.
  useEffect(() => {
    const main = document.querySelector('main[class*="overflow-auto"]') as HTMLElement | null;
    const target: HTMLElement | Window = main || window;
    const getY = () => (main ? main.scrollTop : window.scrollY);
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = getY() > 24;
        setCompact((prev) => (prev !== next ? next : prev));
      });
    };
    target.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      target.removeEventListener('scroll', onScroll as EventListener);
      cancelAnimationFrame(raf);
    };
  }, [location.pathname]);

  useEffect(() => {
    document.documentElement.style.setProperty('--header-h', compact ? '40px' : '56px');
  }, [compact]);

  // Load quick nav items only when popover is opened; cache for 60s to avoid refetching
  const { data: quickNavItems = [] } = useQuery<QuickNavItem[]>({
    queryKey: ['quick-nav'],
    enabled: showQuickNav,
    staleTime: 60_000,
    queryFn: async () => {
      const [{ data: patients }, { data: requests }] = await Promise.all([
        supabase.from('patients').select('id, patient_name').order('patient_name').limit(50),
        supabase.from('case_requests').select('id, patient_name, request_type, status').eq('is_deleted', false).order('created_at', { ascending: false }).limit(30),
      ]);
      const items: QuickNavItem[] = [];
      (patients || []).forEach((p: any) => items.push({ id: p.id, label: p.patient_name, sub: 'Patient', url: `/patient/${p.id}` }));
      (requests || []).forEach((r: any) => items.push({ id: r.id, label: `${r.patient_name} — ${r.request_type}`, sub: `Request (${r.status})`, url: `/case-submission/${r.id}` }));
      return items;
    },
  });

  // Close on outside click
  useEffect(() => {
    if (!showQuickNav) return;
    const handler = (e: MouseEvent) => {
      if (quickNavRef.current && !quickNavRef.current.contains(e.target as Node)) setShowQuickNav(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showQuickNav]);

  // Note: the global CommandPalette (mounted in Layout.tsx) listens for
  // `lov:open-quick-nav` so the TabBar "+" works on every route, including
  // ones where <Header /> isn't mounted (kiosk, public). Don't add a
  // duplicate listener here — it would race with the palette.

  const filteredItems = quickSearch
    ? quickNavItems.filter(i => i.label.toLowerCase().includes(quickSearch.toLowerCase()))
    : quickNavItems;

  return (
    <header
      className="border-b border-border/50 bg-card/95 backdrop-blur-md shadow-xs sticky top-0 z-30 transition-[height] duration-200"
      style={{ height: 'var(--header-h, 56px)' }}
    >
      <div
        className="container mx-auto flex items-center justify-between h-full px-2 sm:px-4"
      >
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          {leftActions}
          <div className="shrink-0 cursor-pointer" onClick={() => navigate('/')} title="Home">
            <SnaponLogo size={compact ? 22 : 28} />
          </div>
          {title && (
            <span className={`font-semibold truncate hidden sm:inline-block max-w-[40vw] sm:max-w-xs transition-all ${compact ? 'text-xs' : 'text-sm'}`}>
              {title}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-2">
          {children}

          {/* Quick Nav Search */}
          <div className="relative" ref={quickNavRef}>
            <Button variant="ghost" size="icon" onClick={() => setShowQuickNav(!showQuickNav)} title="Quick Navigation">
              <Search className="w-4 h-4" />
            </Button>
            {showQuickNav && (
              <div className="absolute right-0 top-10 w-[calc(100vw-1rem)] sm:w-80 bg-popover border rounded-lg shadow-lg z-50">
                <div className="p-2 border-b">
                  <Input
                    placeholder="Search cases, patients..."
                    value={quickSearch}
                    onChange={e => setQuickSearch(e.target.value)}
                    className="h-8 text-xs"
                    autoFocus
                  />
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {filteredItems.length > 0 ? filteredItems.slice(0, 20).map(item => (
                    <div key={`${item.sub}-${item.id}`}
                      className="px-3 py-2 text-sm hover:bg-accent cursor-pointer flex items-center justify-between"
                      onClick={() => { navigate(item.url); setShowQuickNav(false); setQuickSearch(''); }}>
                      <span className="truncate font-medium text-xs">{item.label}</span>
                      <span className="text-[10px] text-muted-foreground shrink-0 ml-2">{item.sub}</span>
                    </div>
                  )) : (
                    <div className="px-3 py-4 text-sm text-muted-foreground text-center">
                      {quickSearch.length > 0 ? 'No results found' : 'Loading...'}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <span className="text-xs text-muted-foreground hidden lg:block max-w-[180px] truncate">{user?.email}</span>
          <div className="hidden sm:block"><ThemeToggle /></div>
          <div className="hidden sm:block"><RoleSwitcher /></div>
          <NotificationBell />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setHelpOpen(true)}
            title="Visual help guides"
          >
            <HelpCircle className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => navigate('/profile')} title="Profile">
            <User className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={signOut} title="Sign out" className="hidden sm:inline-flex">
            <LogOut className="w-4 h-4" />
          </Button>
          {/* Mobile overflow — collapses theme/role/sign-out under sm */}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="sm:hidden" title="More">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Theme</span>
                <ThemeToggle />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Role</span>
                <RoleSwitcher />
              </div>
              <Button variant="outline" size="sm" className="w-full justify-start gap-2" onClick={signOut}>
                <LogOut className="w-3.5 h-3.5" /> Sign out
              </Button>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {helpOpen && (
        <Suspense fallback={null}>
          <VisualGuidePane open={helpOpen} onOpenChange={setHelpOpen} currentRoute={location.pathname} />
        </Suspense>
      )}
    </header>
  );
}
