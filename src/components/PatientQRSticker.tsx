import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { Copy, Check, Stethoscope, Users, Camera, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { getPublicUrl } from '@/lib/share-utils';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';

interface PatientQRStickerProps {
  patientId: string;
  patientName?: string;
  patientIdLabel?: string | null;
  size?: number;
  /**
   * Optional public share token. Three QR modes are exposed:
   *  - "Clinician" → /patient/<id>     in-app deep link (login required)
   *  - "Patient"   → /p/<share_token>  public mini-app (no login)
   *  - "Snap"      → /snap/<capture_token>  doctor's snap & capture session
   *                  (phone camera or in-app scanner; login required to write)
   */
  shareToken?: string | null;
  /** Initial mode; defaults to 'snap' (the production sticker workflow). */
  defaultMode?: 'clinician' | 'patient' | 'snap';
}

type Mode = 'clinician' | 'patient' | 'snap';

export default function PatientQRSticker({
  patientId, patientName, patientIdLabel, size = 180, shareToken,
  defaultMode = 'snap',
}: PatientQRStickerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [captureToken, setCaptureToken] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);

  // Lazily issue/fetch the capture token the first time Snap mode is selected.
  useEffect(() => {
    if (mode !== 'snap' || captureToken || issuing) return;
    setIssuing(true);
    (async () => {
      const { data, error } = await supabase.rpc('issue_capture_token', { _patient_id: patientId });
      if (error) {
        console.error('[snap] issue token failed', error);
        toast.error('Could not create snap link');
      } else if (typeof data === 'string') {
        setCaptureToken(data);
      }
      setIssuing(false);
    })();
  }, [mode, captureToken, issuing, patientId]);

  const path = mode === 'patient' && shareToken
    ? `/p/${shareToken}`
    : mode === 'snap' && captureToken
      ? `/snap/${captureToken}`
      : `/patient/${patientId}`;
  const url = getPublicUrl(path);
  const qrReady = mode !== 'snap' || !!captureToken;

  useEffect(() => {
    if (!canvasRef.current || !url || !qrReady) return;
    QRCode.toCanvas(canvasRef.current, url, { width: size, margin: 1, errorCorrectionLevel: 'M' });
  }, [url, size, qrReady]);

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

  const ModeBtn = ({ value, icon: Icon, label }: { value: Mode; icon: typeof Stethoscope; label: string }) => (
    <button
      type="button"
      onClick={() => setMode(value)}
      className={cn(
        'flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors',
        mode === value ? 'bg-white text-black shadow-xs' : 'text-muted-foreground hover:text-black',
      )}
    >
      <Icon className="h-3 w-3" /> {label}
    </button>
  );

  const accent =
    mode === 'snap' ? 'text-warning' :
    mode === 'patient' ? 'text-success' : 'text-info';
  const caption =
    mode === 'snap' ? 'Snap · scan sticker to capture voice / photos / docs for this project' :
    mode === 'patient' ? 'Public · share with patient (no login)' :
    'In-app · scan to open case (login required)';

  return (
    <div className="inline-flex flex-col items-center gap-2 p-3 border rounded-lg bg-white">
      <div className="flex items-center gap-1 p-0.5 rounded-md bg-muted print:hidden">
        {ModeBtn({ value: "snap", icon: Camera, label: "Snap" })}
        {ModeBtn({ value: "clinician", icon: Stethoscope, label: "Clinician" })}
        {shareToken && ModeBtn({ value: "patient", icon: Users, label: "Patient" })}
      </div>

      <div className="relative" style={{ width: size, height: size }}>
        <canvas ref={canvasRef} className={qrReady ? '' : 'opacity-30'} />
        {!qrReady && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>

      {patientName && <p className="text-xs font-semibold text-black mt-1 max-w-[180px] truncate">{patientName}</p>}
      {patientIdLabel && <p className="text-[10px] text-muted-foreground font-mono">{patientIdLabel}</p>}

      <p className={cn('text-[10px] font-semibold uppercase tracking-wide print:hidden', accent)}>
        {caption}
      </p>

      <p className="text-[10px] text-muted-foreground font-mono max-w-[200px] break-all text-center leading-tight">{url}</p>
      <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1 print:hidden" onClick={copy} disabled={!qrReady}>
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
      <p className="text-[9px] text-muted-foreground">Snap-on Braces</p>
    </div>
  );
}
