import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Scanner } from '@yudiel/react-qr-scanner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { X } from 'lucide-react';
import { toast } from 'sonner';

interface ScanQRButtonProps {
  /** Controlled open state — when provided, this component renders only the dialog (no FAB). */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Controlled QR-scan dialog. Works on desktop (webcam) and mobile (back camera).
 * Includes a "Paste link instead" fallback for environments where the camera
 * isn't available (e.g. preview iframes, denied permissions, kiosks).
 */
export default function ScanQRButton({ open, onOpenChange }: ScanQRButtonProps) {
  const navigate = useNavigate();
  const [pasted, setPasted] = useState('');

  const route = (raw: string): boolean => {
    try {
      const url = raw.startsWith('http') ? new URL(raw) : new URL(raw, window.location.origin);
      const mSnap = url.pathname.match(/\/snap\/([\w-]{6,})/);
      if (mSnap) { onOpenChange(false); navigate(`/snap/${mSnap[1]}`); return true; }
      const m = url.pathname.match(/\/patient\/([0-9a-f-]{36})/i);
      if (m) { onOpenChange(false); navigate(`/patient/${m[1]}`); return true; }
      const m2 = url.pathname.match(/\/p\/([0-9a-f-]{36})/i);
      if (m2) { onOpenChange(false); navigate(`/p/${m2[1]}`); return true; }
    } catch { /* fall through */ }
    return false;
  };

  const handleScan = (results: Array<{ rawValue: string }>) => {
    const raw = results?.[0]?.rawValue;
    if (!raw) return;
    if (!route(raw)) toast.error('Not a Snap-on patient QR code');
  };

  const handlePaste = () => {
    if (!pasted.trim()) return;
    if (!route(pasted.trim())) toast.error('Link not recognised');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHeader className="p-4 pb-2 flex flex-row items-center justify-between">
          <DialogTitle>Scan patient folder</DialogTitle>
          <Button variant="ghost" size="icon" onClick={() => onOpenChange(false)}>
            <X className="h-4 w-4" />
          </Button>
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
        <div className="p-3 space-y-2">
          <p className="text-xs text-muted-foreground text-center">
            Point camera at the QR sticker — or paste a link below.
          </p>
          <div className="flex gap-2">
            <Input
              placeholder="Paste /snap/… or /patient/… link"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handlePaste()}
              className="text-xs"
            />
            <Button size="sm" onClick={handlePaste} disabled={!pasted.trim()}>Open</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
