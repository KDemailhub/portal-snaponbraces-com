import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Camera, RefreshCw, Trash2, X, Check, Loader2, Zap, ZapOff } from 'lucide-react';
import { toast } from 'sonner';

interface Shot {
  file: File;
  url: string;
}

interface BurstCameraDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Called once with every shot taken in this session. */
  onDone: (files: File[]) => void;
}

/**
 * In-app burst camera: keeps the live stream open so many photos can be shot
 * back-to-back without re-opening the OS camera between each frame.
 */
export default function BurstCameraDialog({ open, onOpenChange, onDone }: BurstCameraDialogProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const start = useCallback(async (mode: 'environment' | 'user') => {
    setStarting(true);
    setError(null);
    try {
      stop();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      // Torch (flash) is only exposed on rear cameras of some Android devices.
      const track = stream.getVideoTracks()[0];
      const caps = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
      setTorchSupported(!!caps.torch);
      setTorchOn(false);
    } catch (e: any) {
      setError(
        e?.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in your browser settings, or use “Shoot photo”.'
          : 'No camera available on this device. Use “Shoot photo” or “Add files” instead.',
      );
    } finally {
      setStarting(false);
    }
  }, [stop]);

  useEffect(() => {
    if (!open) {
      stop();
      setShots((prev) => { prev.forEach((s) => URL.revokeObjectURL(s.url)); return []; });
      setError(null);
      setTorchOn(false);
      setTorchSupported(false);
      return;
    }
    void start(facing);
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const flip = async () => {
    const next = facing === 'environment' ? 'user' : 'environment';
    setFacing(next);
    await start(next);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      toast.info('This device/browser does not allow the flash to be controlled from the browser.');
    }
  };

  const shoot = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
    if (!blob) return;
    const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const file = new File([blob], `shot-${stamp}-${Math.random().toString(36).slice(2, 6)}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
    setShots((prev) => [...prev, { file, url: URL.createObjectURL(file) }]);
    if (navigator.vibrate) navigator.vibrate(15);
  }, []);

  const removeShot = (i: number) => {
    setShots((prev) => {
      const next = [...prev];
      const [gone] = next.splice(i, 1);
      if (gone) URL.revokeObjectURL(gone.url);
      return next;
    });
  };

  const finish = () => {
    if (!shots.length) { onOpenChange(false); return; }
    onDone(shots.map((s) => s.file));
    toast.success(`${shots.length} photo${shots.length > 1 ? 's' : ''} added`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden gap-0">
        <div className="relative bg-black aspect-[3/4] sm:aspect-video">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          {starting && (
            <div className="absolute inset-0 grid place-items-center text-primary-foreground">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          )}
          {error && (
            <div className="absolute inset-0 grid place-items-center p-6 text-center text-xs text-primary-foreground">
              {error}
            </div>
          )}
          <div className="absolute top-2 right-2 flex gap-2">
            {torchSupported && (
              <Button
                type="button"
                size="icon"
                variant={torchOn ? 'default' : 'secondary'}
                className="h-9 w-9 rounded-full"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); void toggleTorch(); }}
                aria-label={torchOn ? 'Turn flash off' : 'Turn flash on'}
              >
                {torchOn ? <Zap className="h-4 w-4" /> : <ZapOff className="h-4 w-4" />}
              </Button>
            )}
            <Button type="button" size="icon" variant="secondary" className="h-9 w-9 rounded-full" onClick={flip} aria-label="Switch camera">
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button type="button" size="icon" variant="secondary" className="h-9 w-9 rounded-full" onClick={() => onOpenChange(false)} aria-label="Close camera">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="absolute bottom-3 left-0 right-0 flex items-center justify-center gap-4">
            <span className="rounded-full bg-black/50 px-3 py-1 text-xs text-white">{shots.length} shot{shots.length === 1 ? '' : 's'}</span>
            <button
              type="button"
              onClick={shoot}
              disabled={!!error || starting}
              aria-label="Take photo"
              className="h-16 w-16 rounded-full border-4 border-white bg-white/30 active:scale-95 transition disabled:opacity-40"
            >
              <Camera className="h-6 w-6 mx-auto text-white" />
            </button>
          </div>
        </div>

        {shots.length > 0 && (
          <div className="flex gap-2 overflow-x-auto p-2 border-b">
            {shots.map((s, i) => (
              <div key={s.url} className="relative shrink-0">
                <img src={s.url} alt={`Shot ${i + 1}`} className="h-16 w-16 rounded object-cover" />
                <button
                  type="button"
                  onClick={() => removeShot(i)}
                  aria-label={`Remove shot ${i + 1}`}
                  className="absolute -top-1 -right-1 rounded-full bg-destructive p-0.5 text-destructive-foreground"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 p-3">
          <p className="text-[11px] text-muted-foreground">
            Keep shooting — the camera stays open.
            {!torchSupported && ' Browser cameras cannot access the flash. For flash photos, use Shoot photo mode.'}
          </p>
          <Button type="button" size="sm" onClick={finish} disabled={!shots.length}>
            <Check className="h-4 w-4 mr-1" /> Add {shots.length || ''} photo{shots.length === 1 ? '' : 's'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}