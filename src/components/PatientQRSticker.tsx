import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { Copy, Check } from 'lucide-react';
import { toast } from 'sonner';
import { getPublicUrl } from '@/lib/share-utils';

interface PatientQRStickerProps {
  patientId: string;
  patientName?: string;
  patientIdLabel?: string | null;
  size?: number;
  /**
   * Optional public share token. If provided, the QR encodes the patient
   * mini-app link (`/p/<token>`) on the custom domain — safe to give to
   * patients/relatives. Otherwise falls back to the clinician URL
   * (`/patient/<id>`) on the custom domain.
   */
  shareToken?: string | null;
}

/**
 * Printable QR sticker. Always uses the production custom domain so the
 * scanner never lands on the editor's "Request access" page.
 */
export default function PatientQRSticker({ patientId, patientName, patientIdLabel, size = 180, shareToken }: PatientQRStickerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);
  const path = shareToken ? `/p/${shareToken}` : `/patient/${patientId}`;
  const url = getPublicUrl(path);

  useEffect(() => {
    if (!canvasRef.current || !url) return;
    QRCode.toCanvas(canvasRef.current, url, { width: size, margin: 1, errorCorrectionLevel: 'M' });
  }, [url, size]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success('Link copied');
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy');
    }
  };

  return (
    <div className="inline-flex flex-col items-center gap-2 p-3 border rounded-lg bg-white">
      <canvas ref={canvasRef} />
      {patientName && <p className="text-xs font-semibold text-black mt-1 max-w-[180px] truncate">{patientName}</p>}
      {patientIdLabel && <p className="text-[10px] text-gray-600 font-mono">{patientIdLabel}</p>}
      <p className="text-[10px] text-gray-700 font-mono max-w-[200px] break-all text-center leading-tight">{url}</p>
      <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1 print:hidden" onClick={copy}>
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
      <p className="text-[9px] text-gray-500">Snap-on Braces</p>
    </div>
  );
}
