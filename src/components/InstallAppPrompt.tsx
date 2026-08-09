import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Download, Share, X } from 'lucide-react';
import { Link } from '@/lib/router-compat';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'install-prompt-dismissed-at';
const SNOOZE_MS = 1000 * 60 * 60 * 24 * 14; // 2 weeks

/**
 * Bottom banner offering home-screen installation (Android prompt / iOS
 * instructions). Dismissing the full card collapses it to a slim, always
 * available "Install app" pill on phones so the option is never lost.
 */
export default function InstallAppPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [show, setShow] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [isPhone, setIsPhone] = useState(false);

  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const inIframe = window.self !== window.top;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;
    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    const snoozed = dismissedAt > 0 && Date.now() - dismissedAt < SNOOZE_MS;
    if (inIframe || standalone) return;

    const phoneQuery = window.matchMedia('(max-width: 767px)');
    setIsPhone(phoneQuery.matches);
    const onPhoneChange = () => setIsPhone(phoneQuery.matches);
    phoneQuery.addEventListener('change', onPhoneChange);

    // Snoozed users keep the collapsed pill on phones instead of losing the option.
    if (snoozed) {
      setCollapsed(true);
      if (phoneQuery.matches) setShow(true);
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setShow(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);

    // iOS never fires beforeinstallprompt — show the Share → Add to Home Screen hint.
    if (isIOS && phoneQuery.matches) setShow(true);

    const onInstalled = () => setShow(false);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      phoneQuery.removeEventListener('change', onPhoneChange);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [isIOS]);

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    // On phones keep a slim pill; on desktop hide entirely.
    if (isPhone) setCollapsed(true);
    else setShow(false);
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
    setShow(false);
  };

  if (!show) return null;

  if (collapsed) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-[55] flex justify-center pb-safe pointer-events-none md:hidden">
        <Button
          size="sm"
          variant="secondary"
          className="pointer-events-auto mb-2 h-9 rounded-full border shadow-md text-xs gap-1.5"
          onClick={() => (deferred ? void install() : setCollapsed(false))}
        >
          <Download className="h-3.5 w-3.5" /> Install app
        </Button>
      </div>
    );
  }

  return (
    <div className="fixed inset-x-2 bottom-2 z-[60] mx-auto max-w-md rounded-xl border bg-card p-3 shadow-lg pb-safe">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-lg bg-primary/10 p-2">
          {isIOS && !deferred ? <Share className="h-4 w-4 text-primary" /> : <Download className="h-4 w-4 text-primary" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Install this app</p>
          <p className="text-xs text-muted-foreground">
            {isIOS && !deferred
              ? 'Tap Share, then “Add to Home Screen” for a full-screen app.'
              : 'Add it to your home screen for faster, full-screen access.'}
          </p>
          <div className="mt-2 flex gap-2">
            {deferred ? (
              <Button size="sm" className="h-8 text-xs" onClick={install}>Install</Button>
            ) : (
              <Button asChild size="sm" className="h-8 text-xs" onClick={dismiss}>
                <Link to="/install">How to install</Link>
              </Button>
            )}
            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={dismiss}>Not now</Button>
          </div>
        </div>
        <button type="button" onClick={dismiss} aria-label="Dismiss install prompt" className="text-muted-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}