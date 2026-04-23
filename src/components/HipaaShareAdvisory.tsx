import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ShieldAlert } from 'lucide-react';

interface Props {
  token: string;
}

const STORAGE_PREFIX = 'hipaa-advisory-ack:';

export default function HipaaShareAdvisory({ token }: Props) {
  const [open, setOpen] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (!token) return;
    const acked = localStorage.getItem(STORAGE_PREFIX + token) === '1';
    setAcknowledged(acked);
    if (!acked) setOpen(true);
  }, [token]);

  const handleAccept = () => {
    localStorage.setItem(STORAGE_PREFIX + token, '1');
    setAcknowledged(true);
    setOpen(false);
  };

  const handleDecline = () => {
    setOpen(false);
    window.location.href = 'about:blank';
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !v && handleDecline()}>
        <DialogContent className="max-w-lg print:hidden">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <ShieldAlert className="h-5 w-5 text-destructive" />
              <DialogTitle>Protected health information</DialogTitle>
            </div>
            <DialogDescription className="pt-2 text-sm leading-relaxed">
              This page contains protected health information (PHI). Anyone with this link can view it.
              <ul className="list-disc pl-5 mt-3 space-y-1 text-foreground">
                <li>Do <strong>not</strong> forward, screenshot, or post this link publicly.</li>
                <li>Treat the contents per HIPAA / DPDPA confidentiality rules.</li>
                <li>By continuing you confirm you are an authorised recipient.</li>
              </ul>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={handleDecline}>Close</Button>
            <Button onClick={handleAccept}>I understand, continue</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {acknowledged && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200 text-xs px-4 py-1.5 flex items-center gap-2 print:hidden">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>Sensitive medical content — handle per HIPAA / DPDPA. Do not forward this link.</span>
        </div>
      )}
    </>
  );
}
