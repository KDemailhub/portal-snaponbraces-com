/**
 * Patient-portal consent signing: the signed-in patient (or their parent /
 * guardian) draws a signature on screen. The database function
 * patient_sign_own_consent checks the caller is the project's own portal
 * login and stores the signature atomically.
 */
import { useRef, useState } from 'react';
import SignatureCanvas from 'react-signature-canvas';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { Loader2, Eraser } from 'lucide-react';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  consentId: string;
  templateName: string;
  defaultName?: string;
  onSigned: () => void;
}

export default function PortalConsentSignDialog({ open, onOpenChange, consentId, templateName, defaultName = '', onSigned }: Props) {
  const sigRef = useRef<SignatureCanvas | null>(null);
  const [name, setName] = useState(defaultName);
  const [guardian, setGuardian] = useState(false);
  const [relationship, setRelationship] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) { toast.error('Please type your full name'); return; }
    if (guardian && !relationship.trim()) { toast.error('Please enter your relationship to the patient'); return; }
    if (!sigRef.current || sigRef.current.isEmpty()) { toast.error('Please draw your signature in the box'); return; }
    if (!agree) { toast.error('Please tick that you have read and agree'); return; }
    setBusy(true);
    const signature = sigRef.current.getTrimmedCanvas().toDataURL('image/png');
    const { error } = await supabase.rpc('patient_sign_own_consent' as never, {
      _payload: {
        consent_id: consentId, signer_name: name.trim(), signature,
        signed_by_guardian: guardian, guardian_relationship: guardian ? relationship.trim() : null,
        user_agent: navigator.userAgent,
      },
    } as never);
    setBusy(false);
    if (error) { toast.error(error.message || 'Could not sign the consent'); return; }
    toast.success('Consent signed — thank you');
    onOpenChange(false);
    onSigned();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Sign: {templateName}</DialogTitle>
          <DialogDescription>Draw your signature with your finger or mouse.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={guardian} onCheckedChange={(v) => setGuardian(!!v)} />
            I am signing as the patient's parent or guardian
          </label>
          <div>
            <Label className="text-xs">{guardian ? 'Your full name (parent / guardian)' : 'Your full name'}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </div>
          {guardian && (
            <div>
              <Label className="text-xs">Relationship to patient</Label>
              <Input value={relationship} onChange={(e) => setRelationship(e.target.value)} maxLength={60} placeholder="e.g. Mother" />
            </div>
          )}
          <div className="rounded border bg-background">
            <SignatureCanvas ref={sigRef} canvasProps={{ className: 'w-full h-40 touch-none' }} />
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => sigRef.current?.clear()}>
            <Eraser className="w-3 h-3 mr-1" /> Clear signature
          </Button>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={agree} onCheckedChange={(v) => setAgree(!!v)} className="mt-0.5" />
            I have read this consent form and agree to it.
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="w-3 h-3 mr-1 animate-spin" />} Sign consent
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
