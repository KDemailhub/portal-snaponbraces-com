import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

interface PatientQRStickerProps {
  patientId: string;
  patientName?: string;
  patientIdLabel?: string | null;
  size?: number;
}

/**
 * Printable QR sticker that links straight to /patient/<id>.
 * Doctor scans the sticker on the physical folder → instant case open on phone.
 */
export default function PatientQRSticker({ patientId, patientName, patientIdLabel, size = 180 }: PatientQRStickerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const url = typeof window !== 'undefined' ? `${window.location.origin}/patient/${patientId}` : '';

  useEffect(() => {
    if (!canvasRef.current || !url) return;
    QRCode.toCanvas(canvasRef.current, url, { width: size, margin: 1, errorCorrectionLevel: 'M' });
  }, [url, size]);

  return (
    <div className="inline-flex flex-col items-center gap-1 p-3 border rounded-lg bg-white">
      <canvas ref={canvasRef} />
      {patientName && <p className="text-xs font-semibold text-black mt-1 max-w-[180px] truncate">{patientName}</p>}
      {patientIdLabel && <p className="text-[10px] text-gray-600 font-mono">{patientIdLabel}</p>}
      <p className="text-[9px] text-gray-500">Snap-on Braces</p>
    </div>
  );
}
