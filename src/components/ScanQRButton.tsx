import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Scanner } from '@yudiel/react-qr-scanner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { QrCode, X } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Mobile-only floating button: tap → open back camera → scan patient QR sticker → instant case open.
 */
export default function ScanQRButton() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  const handleScan = (results: Array<{ rawValue: string }>) => {
    const raw = results?.[0]?.rawValue;
    if (!raw) return;
    try {
      const url = new URL(raw);
      // /snap/<token> — doctor capture session
      const mSnap = url.pathname.match(/\/snap\/([\w-]{6,})/);
      if (mSnap) {
        setOpen(false);
        navigate(`/snap/${mSnap[1]}`);
        return;
      }
      const m = url.pathname.match(/\/patient\/([0-9a-f-]{36})/i);
      if (m) {
        setOpen(false);
        navigate(`/patient/${m[1]}`);
        return;
      }
      const m2 = url.pathname.match(/\/p\/([0-9a-f-]{36})/i);
      if (m2) {
        setOpen(false);
        navigate(`/p/${m2[1]}`);
        return;
      }
      toast.error('Not a Snap-on patient QR code');
    } catch {
      toast.error('Could not read QR code');
    }
  };

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        size="icon"
        className="md:hidden fixed bottom-20 right-4 z-40 h-12 w-12 rounded-full shadow-lg pb-safe"
        aria-label="Scan patient QR"
      >
        <QrCode className="h-5 w-5" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHeader className="p-4 pb-2 flex flex-row items-center justify-between">
            <DialogTitle>Scan patient folder</DialogTitle>
            <Button variant="ghost" size="icon" onClick={() => setOpen(false)}><X className="h-4 w-4" /></Button>
          </DialogHeader>
          <div className="aspect-square bg-black">
            {open && (
              <Scanner
                onScan={handleScan}
                onError={(e) => console.warn('QR scan error', e)}
                constraints={{ facingMode: 'environment' }}
                styles={{ container: { width: '100%', height: '100%' } }}
              />
            )}
          </div>
          <p className="text-xs text-muted-foreground p-3 text-center">Point camera at the QR code on the patient folder</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
