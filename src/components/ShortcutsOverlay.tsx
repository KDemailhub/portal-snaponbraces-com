import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: '⌘ K  /  Ctrl K', desc: 'Open command palette (search & navigate)' },
  { keys: '?', desc: 'Show this shortcuts overlay' },
  { keys: 'g  d', desc: 'Go to Dashboard' },
  { keys: 'g  p', desc: 'Go to Submitted Cases (Projects)' },
  { keys: 'g  b', desc: 'Go to Billing' },
  { keys: 'g  k', desc: 'Go to Kanban Board' },
  { keys: 'g  m', desc: 'Go to Messages' },
  { keys: 'g  n', desc: 'Go to Notifications' },
  { keys: 'g  a', desc: 'Go to Global Assets' },
  { keys: 'n', desc: 'New Case Request' },
  { keys: 'Esc', desc: 'Close dialogs and overlays' },
];

export default function ShortcutsOverlay() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let lastG = 0;
    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!t) return false;
      const tag = t.tagName?.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
    };

    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTyping(e)) return;

      // ? overlay
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setOpen(prev => !prev);
        return;
      }

      // g <letter> navigation
      const now = Date.now();
      if (e.key === 'g') {
        lastG = now;
        return;
      }
      if (now - lastG < 900) {
        const map: Record<string, string> = {
          d: '/',
          p: '/submitted-cases',
          b: '/billing',
          k: '/kanban',
          m: '/messages',
          n: '/notifications',
          a: '/assets',
        };
        const target = map[e.key.toLowerCase()];
        if (target) {
          e.preventDefault();
          navigate(target);
          lastG = 0;
          return;
        }
      }

      // n => new case
      if (e.key === 'n' && now - lastG > 900) {
        e.preventDefault();
        navigate('/case-submission');
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [navigate]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <div className="space-y-1.5 text-sm">
          {SHORTCUTS.map(s => (
            <div key={s.keys} className="flex items-center justify-between gap-4 py-1.5 border-b border-border/40 last:border-0">
              <span className="text-muted-foreground">{s.desc}</span>
              <kbd className="font-mono text-xs bg-muted px-2 py-0.5 rounded border border-border/60 shrink-0">{s.keys}</kbd>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
