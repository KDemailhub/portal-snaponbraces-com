/**
 * MiniHubPill — global floating pill that opens the existing CommandPalette (⌘K)
 * for instant cross-app search & relational navigation.
 *
 * Performance-first:
 * - Renders only a tiny button (no data fetching, no listeners) until user clicks.
 * - The CommandPalette itself loads its data lazily on first open.
 * - Hidden on /command (already there), /auth, /reset-password, public share routes.
 * - Keyboard shortcut: ⌘J (or Ctrl+J) — distinct from CommandPalette's ⌘K so users
 *   can choose either; both end up in the same dialog.
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const HIDDEN_PREFIXES = ['/command', '/auth', '/reset-password', '/aligner-confirm', '/journey/', '/report/', '/phase/', '/unsubscribe', '/email-unsubscribe', '/admin-activate'];

function dispatchOpenPalette() {
  // The CommandPalette listens for ⌘K — we synthesize the same event so it opens.
  const evt = new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true });
  document.dispatchEvent(evt);
}

export default function MiniHubPill({ className }: { className?: string }) {
  const { pathname } = useLocation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        dispatchOpenPalette();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p))) {
    return null;
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={dispatchOpenPalette}
      aria-label="Quick search across the app"
      className={cn(
        'fixed z-40 bottom-4 right-4 h-10 px-4 rounded-full shadow-lg backdrop-blur-xl bg-card/80 border-border/60 hover:bg-card transition-all',
        'hidden md:inline-flex items-center gap-2',
        className,
      )}
    >
      <Search className="h-4 w-4" />
      <span className="text-sm">Quick find</span>
      <kbd className="ml-1 text-[10px] text-muted-foreground border rounded px-1.5 py-0.5">⌘J</kbd>
    </Button>
  );
}
