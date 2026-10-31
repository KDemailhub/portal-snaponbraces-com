import { useState, useMemo } from 'react';
import { useNavigate, useLocation } from '@/lib/router-compat';
import { LayoutGrid, FolderOpen, PlusCircle, MessageSquare, Menu, CalendarDays, Factory, Bell, User, Users } from 'lucide-react';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useNavCounts } from '@/hooks/useNavCounts';
import { useIsMobile } from '@/hooks/use-mobile';
import { useRouteAccess } from '@/hooks/useRouteAccess';
import MoreDrawer from './MoreDrawer';

interface TabDef {
  id: string;
  label: string;
  icon: any;
  route: string | null;
}

const defaultTabs: TabDef[] = [
  { id: 'home', label: 'Home', icon: LayoutGrid, route: '/' },
  { id: 'patients', label: 'Patients', icon: Users, route: '/dashboard' },
  { id: 'new', label: 'New', icon: PlusCircle, route: null },
  { id: 'messages', label: 'Messages', icon: MessageSquare, route: '/messages' },
  { id: 'more', label: 'More', icon: Menu, route: null },
];

const patientTabs: TabDef[] = [
  { id: 'home', label: 'Home', icon: LayoutGrid, route: '/' },
  { id: 'messages', label: 'Messages', icon: MessageSquare, route: '/messages' },
  { id: 'notifications', label: 'Alerts', icon: Bell, route: '/notifications' },
  { id: 'profile', label: 'Profile', icon: User, route: '/profile' },
];

const receptionistTabs: TabDef[] = [
  { id: 'home', label: 'Home', icon: LayoutGrid, route: '/' },
  { id: 'appointments', label: 'Appts', icon: CalendarDays, route: '/appointments' },
  { id: 'messages', label: 'Messages', icon: MessageSquare, route: '/messages' },
  { id: 'more', label: 'More', icon: Menu, route: null },
];

const productionTabs: TabDef[] = [
  { id: 'home', label: 'Home', icon: LayoutGrid, route: '/' },
  { id: 'production', label: 'Production', icon: Factory, route: '/production' },
  { id: 'messages', label: 'Messages', icon: MessageSquare, route: '/messages' },
  { id: 'more', label: 'More', icon: Menu, route: null },
];

export default function BottomNav() {
  const isMobile = useIsMobile();
  // Desktop short-circuit: component is `md:hidden` in CSS but without this guard
  // it still opens a WebSocket channel + polls case_requests every 2 minutes for
  // every desktop session. Returning null here makes it fully inert above `md`.
  if (!isMobile) return null;
  return <BottomNavMobile />;
}

function BottomNavMobile() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { isPatient, isReceptionist, isProduction, role } = useRole();
  const { canOpen } = useRouteAccess();
  const { casesPending, notificationsUnread, messagesUnread, apptInboxCount } = useNavCounts();
  const [newSheetOpen, setNewSheetOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const tabs = useMemo(() => {
    const source = isPatient ? patientTabs : isReceptionist ? receptionistTabs : isProduction ? productionTabs : defaultTabs;
    return source.filter((tab) => !tab.route || canOpen(tab.route));
  }, [isPatient, isReceptionist, isProduction, canOpen]);

  const mayCreateCase = canOpen('/case-submission');
  const mayCreateInvoice = canOpen('/billing/new');

  const activeTab = tabs.find(t => t.route && location.pathname === t.route)?.id ||
    (location.pathname.startsWith('/patient') || location.pathname.startsWith('/plan') ? 'home' : '');

  const handleTab = (tab: TabDef) => {
    if (tab.id === 'new' && (mayCreateCase || mayCreateInvoice)) {
      setNewSheetOpen(true);
    } else if (tab.id === 'more') {
      setMoreOpen(true);
    } else if (tab.route) {
      navigate(tab.route);
    }
  };

  const badgeFor = (id: string): number => {
    if (id === 'cases') return casesPending;
    if (id === 'messages') return messagesUnread;
    if (id === 'notifications') return notificationsUnread;
    if (id === 'appointments') return apptInboxCount;
    return 0;
  };

  return (
    <>
      <nav aria-label="Mobile navigation" className="fixed bottom-0 left-0 right-0 z-50 md:hidden bg-background border-t h-[calc(3.5rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-around h-14 max-w-lg mx-auto">
          {tabs.map(tab => {
            const isActive = activeTab === tab.id;
            const isNew = tab.id === 'new';
            const count = badgeFor(tab.id);
            return (
              <Button
                key={tab.id}
                variant="ghost"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleTab(tab)}
                className={`flex min-w-0 flex-col items-center justify-center gap-0.5 flex-1 h-full rounded-none px-1 relative transition-colors
                  ${isActive ? 'text-primary' : 'text-muted-foreground'}
                  ${isNew ? '' : 'hover:text-primary/80'}
                `}
              >
                {isNew ? (
                  <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center -mt-3 shadow-lg">
                    <PlusCircle className="h-5 w-5 text-primary-foreground" />
                  </div>
                ) : (
                  <>
                    <tab.icon className="h-5 w-5" />
                    {count > 0 && (
                      <span className="absolute top-1 right-1/4 min-w-4 h-4 px-1 bg-destructive text-destructive-foreground text-[9px] rounded-full flex items-center justify-center font-medium">
                        {count > 9 ? '9+' : count}
                      </span>
                    )}
                  </>
                )}
                <span className="text-[10px] leading-none">{tab.label}</span>
              </Button>
            );
          })}
        </div>
      </nav>

      {/* New Action Sheet */}
      <Sheet open={newSheetOpen} onOpenChange={setNewSheetOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-8">
          <p className="pt-3 text-[11px] font-medium text-muted-foreground">What do you want to add?</p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {mayCreateCase && <Button
              variant="default"
              className="flex flex-col items-center gap-2 h-auto py-5 col-span-2"
              onClick={() => {
                setNewSheetOpen(false);
                window.dispatchEvent(new CustomEvent('lov:open-quick-capture'));
              }}
            >
              <PlusCircle className="h-6 w-6" />
              <span className="text-xs font-semibold">Quick Capture (voice / photo / note)</span>
              <span className="text-[10px] opacity-80 -mt-1">AI sorts it later — fastest entry</span>
            </Button>}
            {mayCreateCase && <Button
              variant="outline"
              className="flex flex-col items-center gap-2 h-auto py-4"
              onClick={() => { setNewSheetOpen(false); navigate('/case-submission'); }}
            >
              <LayoutGrid className="h-5 w-5 text-primary" />
              <span className="text-[11px] font-medium">New Project</span>
            </Button>}
            {mayCreateInvoice && <Button
              variant="outline"
              className="flex flex-col items-center gap-2 h-auto py-4"
              onClick={() => { setNewSheetOpen(false); navigate('/case-submission'); }}
            >
              <FolderOpen className="h-5 w-5 text-primary" />
              <span className="text-[11px] font-medium">New Case</span>
            </Button>}
            <Button
              variant="outline"
              className="flex flex-col items-center gap-2 h-auto py-4 col-span-2"
              onClick={() => { setNewSheetOpen(false); navigate('/billing/new'); }}
            >
              <MessageSquare className="h-5 w-5 text-primary" />
              <span className="text-[11px] font-medium">New Invoice</span>
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* More Drawer */}
      <MoreDrawer open={moreOpen} onOpenChange={setMoreOpen} />
    </>
  );
}
