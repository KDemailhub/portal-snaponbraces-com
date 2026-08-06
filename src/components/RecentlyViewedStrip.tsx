import { useNavigate, useLocation } from '@/lib/router-compat';
import { Clock, X } from 'lucide-react';
import { useRecentlyViewed } from '@/hooks/useRecentlyViewed';
import { useRole } from '@/hooks/useRole';
import { Button } from '@/components/ui/button';

export default function RecentlyViewedStrip() {
  const { items, clear } = useRecentlyViewed();
  const { isPatient } = useRole();
  const navigate = useNavigate();
  const location = useLocation();

  // Patients don't get the staff "recently viewed" chrome
  if (isPatient) return null;

  // Hide on auth and public/share routes
  if (location.pathname.startsWith('/auth') || location.pathname.startsWith('/journey') ||
      location.pathname.startsWith('/report') || location.pathname.startsWith('/phase') ||
      location.pathname.startsWith('/kiosk') || location.pathname.startsWith('/admin-activate') ||
      location.pathname.startsWith('/reset-password') || location.pathname.startsWith('/unsubscribe') ||
      location.pathname.startsWith('/email-unsubscribe')) return null;

  if (items.length === 0) return null;

  return (
    <div className="border-b border-border/40 bg-muted/30">
      <div className="container mx-auto flex items-center gap-2 px-2 sm:px-4 py-1.5 overflow-x-auto scrollbar-thin">
        <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground shrink-0 hidden sm:inline">Recent</span>
        <div className="flex items-center gap-1.5 min-w-0">
          {items.map(item => (
            <button
              key={`${item.type}-${item.id}`}
              onClick={() => navigate(item.path)}
              className="shrink-0 px-2.5 py-1 rounded-full text-xs bg-card border border-border/60 hover:border-primary hover:text-primary transition-colors max-w-[180px] truncate"
              title={`${item.type}: ${item.label}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 ml-auto" onClick={clear} title="Clear recent">
          <X className="w-3 h-3" />
        </Button>
      </div>
    </div>
  );
}
