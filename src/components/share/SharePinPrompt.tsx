/**
 * SharePinPrompt — asked before a PIN-protected shared view (plan / phase /
 * journey) renders any data. Mirrors the companion mini-app prompt.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { KeyRound } from 'lucide-react';

export default function SharePinPrompt({
  onSubmit, message, busy,
}: { onSubmit: (pin: string) => void; message?: string | null; busy?: boolean }) {
  const [pin, setPin] = useState('');
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6">
      <form
        className="w-full max-w-xs space-y-3 text-center"
        onSubmit={(e) => { e.preventDefault(); if (pin.trim().length >= 4) onSubmit(pin.trim()); }}
      >
        <KeyRound className="w-6 h-6 mx-auto text-muted-foreground" />
        <h1 className="text-sm font-medium">This link is protected</h1>
        <p className="text-xs text-muted-foreground">{message || 'Enter the PIN shared with you to view this.'}</p>
        <Input
          autoFocus type="text" maxLength={12} inputMode="numeric" placeholder="PIN"
          value={pin} onChange={(e) => setPin(e.target.value)} className="text-center font-mono"
        />
        <Button type="submit" className="w-full" disabled={busy || pin.trim().length < 4}>Continue</Button>
      </form>
    </div>
  );
}