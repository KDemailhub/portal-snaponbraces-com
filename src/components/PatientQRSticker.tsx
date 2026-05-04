import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { Copy, Check, Stethoscope, Users } from 'lucide-react';
import { toast } from 'sonner';
import { getPublicUrl } from '@/lib/share-utils';
import { cn } from '@/lib/utils';

interface PatientQRStickerProps {
  patientId: string;
  patientName?: string;
  patientIdLabel?: string | null;
  size?: number;
  /**
   * Optional public share token. When present, the user can toggle between:
   *  - "Clinician" QR → /patient/<id> (deep link into the case; opens after
   *    sign-in). Use for in-app scan-to-open workflow at the chair.
   *  - "Patient" QR → /p/<token> (public mini-app; no login). Hand to the
   *    patient/relative for tracking, consents, appointments.
   * Without a share token, only the clinician QR is rendered.
   */
  shareToken?: string | null;
  /** Initial mode; defaults to 'clinician' (the doctor's quick-snap workflow). */
  defaultMode?: 'clinician' | 'patient';
}

/**
 * Printable QR sticker. Always uses the production custom domain so the
 * scanner never lands on the editor's "Request access" page.
 *
 * Two modes serve two distinct workflows:
 *   • Clinician: in-app scan jumps the doctor straight into the case.
 *   • Patient: public mini-app for the patient/relative — no login needed.
 */
export default function PatientQRSticker({
  patientId, patientName, patientIdLabel, size = 180, shareToken,
  defaultMode = 'clinician',
}: PatientQRStickerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<'clinician' | 'patient'>(
    shareToken ? defaultMode : 'clinician',
  );

  const path = mode === 'patient' && shareToken
    ? `/p/${shareToken}`
    : `/patient/${patientId}`;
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

  const isClinician = mode === 'clinician';

  return (
    <div className="inline-flex flex-col items-center gap-2 p-3 border rounded-lg bg-white">
      {/* Mode toggle — only meaningful when both URLs are available */}
      {shareToken && (
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-gray-100 print:hidden">
          <button
            type="button"
            onClick={() => setMode('clinician')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors',
              isClinician ? 'bg-white text-black shadow-sm' : 'text-gray-600 hover:text-black',
            )}
          >
            <Stethoscope className="h-3 w-3" /> Clinician
          </button>
          <button
            type="button"
            onClick={() => setMode('patient')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors',
              !isClinician ? 'bg-white text-black shadow-sm' : 'text-gray-600 hover:text-black',
            )}
          >
            <Users className="h-3 w-3" /> Patient
          </button>
        </div>
      )}

      <canvas ref={canvasRef} />

      {patientName && <p className="text-xs font-semibold text-black mt-1 max-w-[180px] truncate">{patientName}</p>}
      {patientIdLabel && <p className="text-[10px] text-gray-600 font-mono">{patientIdLabel}</p>}

      <p className={cn(
        'text-[10px] font-semibold uppercase tracking-wide print:hidden',
        isClinician ? 'text-blue-700' : 'text-emerald-700',
      )}>
        {isClinician ? 'In-app · scan to open case' : 'Public · share with patient'}
      </p>

      <p className="text-[10px] text-gray-700 font-mono max-w-[200px] break-all text-center leading-tight">{url}</p>
      <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1 print:hidden" onClick={copy}>
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
      <p className="text-[9px] text-gray-500">Snap-on Braces</p>
    </div>
  );
}
