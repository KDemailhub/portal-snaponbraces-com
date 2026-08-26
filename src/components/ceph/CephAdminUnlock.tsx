/**
 * Administrator access dialog for the Ceph calibration tables.
 *
 * Alt+Shift+I anywhere in the Ceph workspace opens it. Unlocking lasts for this
 * browser session only — nothing is written to local storage, and reloading the
 * page locks the ratios and growth increments again.
 */
import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Lock, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { verifyCephUnlock } from '@/lib/ceph/admin-unlock.functions';

export function useCephUnlock() {
  const [unlocked, setUnlocked] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && (e.key === 'i' || e.key === 'I')) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const lock = useCallback(() => setUnlocked(false), []);
  return { unlocked, open, setOpen, setUnlocked, lock };
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onUnlocked: () => void;
}

export default function CephAdminUnlock({ open, onOpenChange, onUnlocked }: Props) {
  const verify = useServerFn(verifyCephUnlock);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await verify({ data: { password } });
      if (res.reason === 'unset') {
        toast.error('No administrator password is configured for this application yet.');
        return;
      }
      if (!res.ok) { toast.error('That password is not correct.'); return; }
      onUnlocked();
      onOpenChange(false);
      setPassword('');
      toast.success('Calibration tables unlocked for this session.');
    } catch {
      toast.error('The password could not be checked. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setPassword(''); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Lock className="w-4 h-4" /> Administrator access</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            This unlocks the soft-tissue response ratios and the growth increment tables for this session.
            They are clinically calibrated defaults — changing them changes every prediction on this analysis.
          </p>
          <div className="space-y-1">
            <Label htmlFor="ceph-admin-pw" className="text-xs">Password</Label>
            <Input
              id="ceph-admin-pw"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={busy || !password}>
            {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Unlock className="w-4 h-4 mr-1" />} Unlock
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
