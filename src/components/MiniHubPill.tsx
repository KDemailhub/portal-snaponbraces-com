/**
 * MiniHubPill — global floating quick-find pill.
 *
 * Two modes:
 *  - On `/command`: hidden (the main hub IS the search).
 *  - Elsewhere: collapsed pill (or 44px FAB on mobile) → expands inline to a
 *    panel with the same HubLiveSearch results. No modal, no AI, no idle traffic.
 *
 * Shortcuts:
 *  - `/` (when not in an input): focus / open the pill.
 *  - `Esc`: close.
 *  - `⌘J` / `Ctrl+J`: open as well.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { useLocation, useNavigate } from '@/lib/router-compat';
import { Search, X, Mic, MicOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { HubLiveSearch, type HubSearchPick } from '@/components/hub/HubLiveSearch';
import { useVoiceIntent } from '@/hooks/useVoiceIntent';
import { toast } from 'sonner';

const HIDDEN_PREFIXES = [
  '/command', '/auth', '/reset-password', '/aligner-confirm',
  '/journey/', '/report/', '/phase/', '/unsubscribe',
  '/email-unsubscribe', '/admin-activate',
];

export default function MiniHubPill({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Voice dictation: stream transcript directly into the search input.
  const onTranscript = useCallback((text: string, isFinal: boolean) => {
    setQuery(text);
    if (isFinal) setTimeout(() => inputRef.current?.focus(), 30);
  }, []);
  const voice = useVoiceIntent(onTranscript);
  const handleMicClick = () => {
    if (!voice.supported) {
      toast.error('Voice not supported in this browser. Try Chrome or Edge.');
      return;
    }
    if (voice.listening) voice.stop();
    else { setQuery(''); voice.start(); }
  };

  // Open / close shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const inField = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      } else if (e.key === '/' && !inField && !open) {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Click-outside close
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const hidden = HIDDEN_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p),
  );
  if (hidden) return null;

  const handlePick = (p: HubSearchPick) => {
    setOpen(false);
    setQuery('');
    if (p.type === 'invoice') navigate(`/billing/${p.id}`);
    else if (p.type === 'patient') navigate(`/patient/${p.id}`);
    else if (p.type === 'case') navigate(`/case-submission/${p.id}`);
    else if (p.patient_id) navigate(`/patient/${p.patient_id}`);
    else navigate('/command');
  };

  return (
    <div
      ref={wrapRef}
      className={cn(
        // z-20 sits below the FloatingDock (z-30) so the Capture FAB tap target is never blocked.
        // Position is supplied by the parent (FloatingDock) via className overrides; default is bottom-right.
        'fixed z-20 bottom-4 right-4',
        // Mobile FAB; desktop expands to a wider panel
        open ? 'w-[min(92vw,520px)]' : 'w-auto',
        className,
      )}
    >
      {!open && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => { setOpen(true); setTimeout(() => inputRef.current?.focus(), 50); }}
          aria-label="Quick search across the app"
          className={cn(
            'rounded-full shadow-lg backdrop-blur-xl bg-card/90 border-border/60 hover:bg-card transition-all',
            // Mobile: 44px circular FAB; Desktop: pill with label
            'h-11 w-11 p-0 md:h-10 md:w-auto md:px-4 md:gap-2',
          )}
        >
          <Search className="h-4 w-4" />
          <span className="hidden md:inline text-sm">Quick find</span>
          <kbd className="hidden md:inline ml-1 text-[10px] text-muted-foreground border rounded px-1.5 py-0.5">/</kbd>
        </Button>
      )}

      {open && (
        <div className="relative rounded-2xl border bg-card/95 backdrop-blur-xl shadow-2xl">
          <div className="flex items-center gap-2 px-3 py-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={voice.listening ? 'Listening…' : 'Search or speak — patients, invoices, cases…'}
              className="border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 h-9"
              aria-label="Quick find"
            />
            <Button
              variant={voice.listening ? 'default' : 'ghost'}
              size="icon"
              className={cn('h-7 w-7', voice.listening && 'animate-pulse')}
              onClick={handleMicClick}
              aria-label={voice.listening ? 'Stop dictation' : 'Start voice dictation'}
              title={voice.supported ? (voice.listening ? 'Stop dictation' : 'Voice search') : 'Voice not supported'}
            >
              {voice.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { voice.stop(); setOpen(false); setQuery(''); }} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <HubLiveSearch query={query} open onPick={handlePick} className="!relative !top-0 !mt-0 !shadow-none !border-0 !bg-transparent" />
        </div>
      )}
    </div>
  );
}
