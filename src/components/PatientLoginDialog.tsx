import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { createPatientLogin } from '@/lib/patient-portal-login.functions';

export default function PatientLoginDialog({ open, onOpenChange, patientId, patientName, defaultEmail }: {
  open: boolean; onOpenChange: (o: boolean) => void; patientId: string; patientName: string; defaultEmail?: string | null;
}) {
  const [email, setEmail] = useState(defaultEmail ?? '');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await createPatientLogin({ data: { patientId, email } });
      toast.success(r.linkSent
        ? `${r.created ? 'Login created' : 'Login already existed'} — sign-in link emailed to ${email}.`
        : 'Login ready, but the email could not be sent. The patient can use "Email me a sign-in link" on the sign-in page.');
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message ?? 'Could not create the login');
    } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Patient login for {patientName}</DialogTitle>
          <DialogDescription>
            The patient (or parent) gets an email with a sign-in link. They will only see this project: plans, appointments, bills and consents. No password is needed.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="pl-email">Patient's email</Label>
          <Input id="pl-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="patient@email.com" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !email}>{busy ? 'Sending…' : 'Create login & email link'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
