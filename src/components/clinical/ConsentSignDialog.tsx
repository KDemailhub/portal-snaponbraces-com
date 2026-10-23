/**
 * ConsentSignDialog — Tier-1 e-signature flow:
 *   1. Patient/guardian signs with finger/stylus (react-signature-canvas).
 *   2. Clinic enters destination (email or phone) → OTP sent.
 *   3. Patient reads OTP → typed in → server validates.
 *   4. Signature image + content hash + audit metadata persisted to
 *      `signed_consents`. A public verification URL `/v/<id>` is shown
 *      and printable.
 *
 * Print: passes through the existing template (placeholders intact). The
 * signature block becomes a printed image + verification QR/URL.
 */
import { useRef, useState } from 'react';
import SignatureCanvas from 'react-signature-canvas';
import { finalizeConsent } from '@/services/consent';
import { useServerFn } from '@tanstack/react-start';
import { sendConsentOtp } from '@/lib/send-consent-otp.functions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { toast } from 'sonner';
import { Loader2, CheckCircle2, Eraser, ShieldCheck } from 'lucide-react';
import { getPublicUrl } from '@/lib/share-utils';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  patientId: string;
  templateId?: string;
  consentId?: string;
  templateName: string;
  renderedHtml: string;
  defaultSignerName?: string;
  defaultEmail?: string;
  /** Patient age in years; under 18 forces parent/guardian signing. */
  patientAge?: number | null;
  onSigned?: (signedConsentId: string) => void;
}

type Step = 'sign' | 'otp' | 'done';

export default function ConsentSignDialog({
  open, onOpenChange, patientId, templateId, consentId, templateName,
  renderedHtml, defaultSignerName = '', defaultEmail = '', patientAge = null, onSigned,
}: Props) {
  const sigRef = useRef<SignatureCanvas | null>(null);
  const sendConsentOtpFn = useServerFn(sendConsentOtp);
  const [step, setStep] = useState<Step>('sign');
  const [signerName, setSignerName] = useState(defaultSignerName);
  const [channel, setChannel] = useState<'email' | 'none'>('email');
  const [destination, setDestination] = useState(defaultEmail);
  const [otpId, setOtpId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [signedId, setSignedId] = useState<string | null>(null);
  const isMinor = patientAge != null && Number(patientAge) < 18;
  const [byGuardian, setByGuardian] = useState(isMinor);
  const guardianOn = isMinor || byGuardian;
  const [gName, setGName] = useState('');
  const [gRel, setGRel] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [gId, setGId] = useState('');
  const [witnessName, setWitnessName] = useState('');
  const [signature, setSignature] = useState('');

  const reset = () => {
    sigRef.current?.clear(); setStep('sign'); setOtpId(null);
    setGName(''); setGRel(''); setGPhone(''); setGId(''); setByGuardian(isMinor);
    setCode(''); setSignedId(null); setBusy(false); setSignature(''); setWitnessName('');
  };

  const handleSendOtp = async () => {
    if (guardianOn && (!gName.trim() || !gRel)) { toast.error('Enter the parent / guardian name and relationship'); return; }
    if (!guardianOn && !signerName.trim()) { toast.error('Enter signer name'); return; }
    if (!sigRef.current || sigRef.current.isEmpty()) { toast.error('Please sign first'); return; }
    if (channel !== 'none' && !destination.trim()) { toast.error('Enter contact for OTP'); return; }
    if (channel === 'none' && !witnessName.trim()) { toast.error('Enter witness name'); return; }
    if (channel === 'none' && witnessName.trim().toLowerCase() === (guardianOn ? gName : signerName).trim().toLowerCase()) {
      toast.error('The witness must be a different person from the signer'); return;
    }
    setSignature(sigRef.current.getCanvas().toDataURL('image/png'));
    setBusy(true);
    if (channel === 'none') { setStep('otp'); setBusy(false); return; }
    try {
      const data = await sendConsentOtpFn({ data: { patientId, channel, destination: destination.trim(), signerName: (guardianOn ? gName : signerName).trim(), renderedHtml } });
      setBusy(false);
      setOtpId((data as any).otpId);
      setStep('otp');
      toast.success(`OTP sent via ${channel}`);
    } catch {
      setBusy(false);
      toast.error('Email verification unavailable. Check the saved patient email and sender setup.');
    }
  };

  const handleVerifyAndSign = async () => {
    setBusy(true);
    try {
      const id = await finalizeConsent({
        consent_id: consentId, patient_id: patientId, template_id: templateId,
        rendered_html: renderedHtml, signature, signer_name: guardianOn ? gName.trim() : signerName.trim(),
        method: channel, otp_id: otpId, code: code.trim(), witness_name: witnessName.trim(),
        signed_by_guardian: guardianOn, guardian_name: guardianOn ? gName.trim() : null,
        guardian_relationship: guardianOn ? gRel : null, guardian_phone: guardianOn ? gPhone.trim() : null,
        guardian_id_proof: guardianOn ? gId.trim() : null, user_agent: navigator.userAgent,
      });
      setSignedId(id); setStep('done'); onSigned?.(id);
      toast.success(channel === 'email' ? 'Consent signed with email verification.' : 'Witnessed consent signature saved.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save signature');
    } finally { setBusy(false); }
  };

  const verifyUrl = signedId ? getPublicUrl(`/v/${signedId}`) : '';

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            E-Signature · Tier 1
          </DialogTitle>
        </DialogHeader>

        {step === 'sign' && (
          <div className="space-y-3">
            {isMinor && (
              <p className="text-xs rounded-md border border-warning/40 bg-warning/10 p-2">
                This patient is under 18. A parent or legal guardian must sign.
              </p>
            )}
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={guardianOn} disabled={isMinor} onCheckedChange={(v) => setByGuardian(!!v)} />
              Signed by parent / guardian on the patient's behalf
            </label>
            {guardianOn ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1 col-span-2">
                  <Label className="text-xs">Parent / guardian full name</Label>
                  <Input value={gName} onChange={(e) => setGName(e.target.value)} className="text-base" maxLength={120} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Relationship</Label>
                  <Select value={gRel} onValueChange={setGRel}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Choose" /></SelectTrigger>
                    <SelectContent>
                      {['Mother', 'Father', 'Legal guardian', 'Grandparent', 'Other relative'].map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Phone (optional)</Label>
                  <Input value={gPhone} onChange={(e) => setGPhone(e.target.value)} placeholder="+254 / +91 …" maxLength={30} />
                </div>
                <div className="space-y-1 col-span-2">
                  <Label className="text-xs">ID document (optional)</Label>
                  <Input value={gId} onChange={(e) => setGId(e.target.value)} placeholder="e.g. National ID / Aadhaar last 4 digits" maxLength={60} />
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs">Signer name</Label>
                <Input value={signerName} onChange={(e) => setSignerName(e.target.value)} className="text-base" />
              </div>
            )}
            <div className="space-y-1">
              <Label className="text-xs">Sign below</Label>
              <div className="border rounded-md bg-background touch-none">
                <SignatureCanvas
                  ref={sigRef}
                  penColor="black"
                  canvasProps={{ 'aria-label': 'Draw signature', className: 'w-full h-40 rounded-md', style: { touchAction: 'none' } }}
                />
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={() => sigRef.current?.clear()} className="text-xs h-7 gap-1">
                <Eraser className="w-3 h-3" /> Clear
              </Button>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Verification channel</Label>
              <RadioGroup value={channel} onValueChange={(v) => { if (v === 'email' || v === 'none') setChannel(v); }} className="flex gap-3 text-xs">
                <label className="flex items-center gap-1"><RadioGroupItem value="email" /> Email OTP</label>
                <label className="flex items-center gap-1"><RadioGroupItem value="none" /> Witnessed (no OTP)</label>
              </RadioGroup>
              {channel !== 'none' && (
                <Input
                  placeholder="Patient's saved email"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="text-base"
                />
              )}
              {channel === 'none' && <Input aria-label="Witness name" placeholder="Witness full name" value={witnessName} onChange={e => setWitnessName(e.target.value)} />}
            </div>
            <DialogFooter>
              <Button onClick={handleSendOtp} disabled={busy} className="gap-1">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {channel === 'none' ? 'Continue' : 'Send OTP'}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'otp' && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {channel === 'email' && `Enter the 6-digit code sent to ${destination}`}
              {channel === 'none' && `Witnessed signing — confirm to record.`}
            </p>
            {otpId && (
              <Input
                placeholder="000000"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className="text-center text-2xl tracking-widest"
              />
            )}
            <DialogFooter className="gap-2">
              <Button variant="ghost" onClick={() => setStep('sign')} disabled={busy}>Back</Button>
              <Button onClick={handleVerifyAndSign} disabled={busy || (!!otpId && code.length !== 6)} className="gap-1">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirm & sign
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'done' && signedId && (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="w-12 h-12 text-success mx-auto" />
            <p className="font-semibold">Consent signed</p>
            <p className="text-xs text-muted-foreground">Tamper-evident record stored. Anyone can verify authenticity at:</p>
            <a href={verifyUrl} target="_blank" rel="noreferrer" className="text-xs text-primary break-all underline">{verifyUrl}</a>
            <DialogFooter>
              <Button onClick={() => { onOpenChange(false); reset(); }}>Done</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
