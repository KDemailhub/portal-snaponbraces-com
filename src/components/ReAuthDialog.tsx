import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShieldAlert, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

interface ReAuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmed: () => void;
  actionLabel?: string;
  description?: string;
}

const SESSION_FRESH_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes

export function requiresReAuth(session: { expires_at?: number } | null): boolean {
  if (!session?.expires_at) return true;
  // Check when session was created (expires_at - 3600 = created_at for default 1h sessions)
  const sessionAge = Date.now() - (session.expires_at * 1000 - 3600 * 1000);
  return sessionAge > SESSION_FRESH_THRESHOLD_MS;
}

export default function ReAuthDialog({ open, onOpenChange, onConfirmed, actionLabel = 'Confirm Action', description }: ReAuthDialogProps) {
  const { user } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    if (!user?.email || !password) return;
    setLoading(true);
    setError('');
    const { error: authError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password,
    });
    setLoading(false);
    if (authError) {
      setError('Incorrect password. Please try again.');
      return;
    }
    setPassword('');
    setError('');
    onOpenChange(false);
    onConfirmed();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { setPassword(''); setError(''); } onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <ShieldAlert className="w-5 h-5" /> Re-Authentication Required
          </DialogTitle>
          <DialogDescription>
            {description || 'This is a critical action. Please enter your password to confirm.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Email</Label>
            <Input value={user?.email || ''} disabled className="text-muted-foreground" />
          </div>
          <div className="space-y-2">
            <Label>Password</Label>
            <Input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Enter your password"
              onKeyDown={e => e.key === 'Enter' && handleConfirm()}
              autoFocus
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={loading || !password}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
            {actionLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
