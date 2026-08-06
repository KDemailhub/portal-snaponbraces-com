import { useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Scanner } from '@yudiel/react-qr-scanner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Camera, Link as LinkIcon, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';

interface ScanQRButtonProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Gesture-gated QR scan dialog.
 * Camera only mounts after the user taps "Start camera scan" — this avoids
 * automatic NotAllowedError in desktop browsers and preview iframes, and
 * keeps the camera permission tied to a direct user gesture.
 * A "Paste link" fallback is always available.
 */
export default function ScanQRButton({ open, onOpenChange }: ScanQRButtonProps) {
  const navigate = useNavigate();
  const [pasted, setPasted] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);

  const reset = () => { setCameraOn(false); setCamError(null); setPasted(''); };
  const close = () => { reset(); onOpenChange(false); };

  const route = (raw: string): boolean => {
    try {
      const url = raw.startsWith('http') ? new URL(raw) : new URL(raw, window.location.origin);
      const mSnap = url.pathname.match(/\/snap\/([\w-]{6,})/);
      if (mSnap) { close(); navigate(`/snap/${mSnap[1]}`); return true; }
      const m = url.pathname.match(/\/patient\/([0-9a-f-]{36})/i);
      if (m) { close(); navigate(`/patient/${m[1]}`); return true; }
      const m2 = url.pathname.match(/\/p\/([0-9a-f-]{36})/i);
      if (m2) { close(); navigate(`/p/${m2[1]}`); return true; }
    } catch { /* fall through */ }
    // Raw token (no slashes) — treat as snap token
    if (/^[\w-]{8,}$/.test(raw.trim()) && !raw.includes('/')) {
      close(); navigate(`/snap/${raw.trim()}`); return true;
    }
    return false;
  };

  const handleScan = (results: Array<{ rawValue: string }>) => {
    const raw = results?.[0]?.rawValue;
    if (!raw) return;
    if (!route(raw)) toast.error('Not a Snap-on patient QR code');
  };

  const handleCamError = (e: unknown) => {
    const msg = (e as Error)?.message || String(e);
    if (/NotAllowed|Permission/i.test(msg)) {
      setCamError('Camera permission was blocked or dismissed. Allow camera access in your browser, or paste the link below.');
    } else if (/NotFound|device/i.test(msg)) {
      setCamError('No camera detected on this device. Paste the link below instead.');
    } else {
      setCamError('Camera unavailable. Paste the link below instead.');
    }
    setCameraOn(false);
  };

  const handlePaste = () => {
    if (!pasted.trim()) return;
    if (!route(pasted.trim())) toast.error('Link not recognised');
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHeader className="p-4 pb-2">
          <DialogTitle>Scan patient QR</DialogTitle>
          <DialogDescription className="text-xs">
            Scan a patient sticker, chairside print or lab slip to jump straight into Snap Capture for that project.
          </DialogDescription>
        </DialogHeader>

        {cameraOn ? (
          <div className="aspect-square bg-black">
            <Scanner
              onScan={handleScan}
              onError={handleCamError}
              constraints={{ facingMode: 'environment' }}
              styles={{ container: { width: '100%', height: '100%' } }}
            />
          </div>
        ) : (
          <div className="aspect-square bg-muted/30 flex flex-col items-center justify-center p-6 gap-3">
            <Camera className="h-10 w-10 text-muted-foreground" />
            <Button onClick={() => { setCamError(null); setCameraOn(true); }} className="gap-2">
              <Camera className="h-4 w-4" /> Start camera scan
            </Button>
            {camError && (
              <p className="text-[11px] text-destructive flex items-start gap-1.5 text-center">
                <AlertCircle className="h-3 w-3 mt-0.5 shrink-0" /> {camError}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground text-center">
              Or paste a Snap link below — works on any device.
            </p>
          </div>
        )}

        <div className="p-3 space-y-2 border-t">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <LinkIcon className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Paste /snap/… link or token"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handlePaste()}
                className="text-xs pl-7"
              />
            </div>
            <Button size="sm" onClick={handlePaste} disabled={!pasted.trim()}>Open</Button>
          </div>
          {cameraOn && (
            <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => setCameraOn(false)}>
              Stop camera
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
