import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Smartphone, Share, PlusSquare, Download, CheckCircle2 } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function Install() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      // iOS Safari standalone
      (window.navigator as any).standalone === true);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', () => setInstalled(true));
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const triggerInstall = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setDeferred(null);
  };

  if (isStandalone || installed) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-background">
        <Card className="max-w-md w-full p-8 text-center space-y-4">
          <CheckCircle2 className="h-14 w-14 text-primary mx-auto" />
          <h1 className="text-2xl font-bold">You're all set</h1>
          <p className="text-muted-foreground">
            Snap-on is installed on this device. You can launch it from your home screen — and it will
            still open without a connection, showing the last screens you visited.
          </p>
          <Button asChild className="w-full"><a href="/">Open the app</a></Button>
        </Card>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background pt-safe pb-safe">
      <div className="max-w-lg mx-auto px-6 py-10 space-y-6">
        <header className="text-center space-y-3">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10">
            <Smartphone className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-3xl font-bold">Install Snap-on</h1>
          <p className="text-muted-foreground">Get the full-screen, app-like experience on your phone or tablet.</p>
        </header>

        {!isIOS && (
          <Card className="p-6 space-y-4">
            <h2 className="font-semibold flex items-center gap-2"><Download className="h-5 w-5 text-primary" /> Android / Chrome / Edge</h2>
            <p className="text-sm text-muted-foreground">
              {deferred
                ? 'Tap the button below to install the app.'
                : 'If your browser supports installation, an option will appear in the menu (⋮) as "Install app" or "Add to Home screen".'}
            </p>
            <Button onClick={triggerInstall} disabled={!deferred} className="w-full">
              {deferred ? 'Install Snap-on' : 'Open browser menu → Install app'}
            </Button>
          </Card>
        )}

        <Card className="p-6 space-y-4">
          <h2 className="font-semibold flex items-center gap-2"><Share className="h-5 w-5 text-primary" /> iPhone / iPad (Safari)</h2>
          <ol className="text-sm space-y-3 text-muted-foreground list-decimal list-inside">
            <li>Tap the <strong>Share</strong> icon <Share className="inline h-4 w-4 mx-1" /> at the bottom of Safari.</li>
            <li>Scroll and tap <strong>Add to Home Screen</strong> <PlusSquare className="inline h-4 w-4 mx-1" />.</li>
            <li>Tap <strong>Add</strong> in the top-right corner.</li>
            <li>Open Snap-on from your home screen — it will run full-screen.</li>
          </ol>
        </Card>

        <Card className="p-6 space-y-2">
          <h2 className="font-semibold">What works without a connection</h2>
          <ul className="text-sm text-muted-foreground space-y-1.5 list-disc list-inside">
            <li>The app opens instead of showing a blank screen — no white page in a basement operatory.</li>
            <li>Pages you already opened on this device can be read again from the saved copy.</li>
            <li>An orange-red banner tells you clearly that you are offline and looking at saved data.</li>
          </ul>
          <h2 className="font-semibold pt-2">What does not work yet</h2>
          <ul className="text-sm text-muted-foreground space-y-1.5 list-disc list-inside">
            <li><strong>Nothing can be saved while offline.</strong> Every save button is disabled and says so.</li>
            <li>Screens you have never opened on this device cannot be shown offline.</li>
            <li>Shared links (patient plans, estimates, reports) are always fetched live and never saved on the device.</li>
          </ul>
          <p className="text-xs text-muted-foreground pt-1">
            The app keeps a copy of its own screens on this device. Reconnect to save any work.
          </p>
        </Card>
      </div>
    </main>
  );
}
