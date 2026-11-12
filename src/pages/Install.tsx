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
          <p className="text-muted-foreground">Snap-on is installed on this device. You can launch it from your home screen.</p>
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
          <p className="text-muted-foreground">Add it to your home screen and open it like an app on your phone or tablet.</p>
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

        <p className="text-xs text-center text-muted-foreground">
          Installing does not store any patient data offline. The app always loads fresh data when opened.
        </p>
      </div>
    </main>
  );
}
