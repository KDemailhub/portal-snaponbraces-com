import { useState } from 'react';
import { signupRequestSubmit } from '@/lib/signup-request-submit.functions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { CheckCircle2 } from 'lucide-react';

// Curated dial-code list. Keeps the form lean — applicants type their
// own number; we only need the dial-code prefix from a picker.
const DIAL_CODES: { code: string; label: string }[] = [
  { code: '+91', label: '🇮🇳 +91 India' },
  { code: '+254', label: '🇰🇪 +254 Kenya' },
  { code: '+255', label: '🇹🇿 +255 Tanzania' },
  { code: '+256', label: '🇺🇬 +256 Uganda' },
  { code: '+250', label: '🇷🇼 +250 Rwanda' },
  { code: '+251', label: '🇪🇹 +251 Ethiopia' },
  { code: '+257', label: '🇧🇮 +257 Burundi' },
  { code: '+211', label: '🇸🇸 +211 South Sudan' },
  { code: '+1', label: '🇺🇸 +1 USA/Canada' },
  { code: '+44', label: '🇬🇧 +44 United Kingdom' },
  { code: '+971', label: '🇦🇪 +971 UAE' },
  { code: '+966', label: '🇸🇦 +966 Saudi Arabia' },
  { code: '+65', label: '🇸🇬 +65 Singapore' },
  { code: '+61', label: '🇦🇺 +61 Australia' },
  { code: '+49', label: '🇩🇪 +49 Germany' },
  { code: '+33', label: '🇫🇷 +33 France' },
  { code: '+39', label: '🇮🇹 +39 Italy' },
  { code: '+34', label: '🇪🇸 +34 Spain' },
  { code: '+31', label: '🇳🇱 +31 Netherlands' },
  { code: '+81', label: '🇯🇵 +81 Japan' },
  { code: '+82', label: '🇰🇷 +82 South Korea' },
  { code: '+86', label: '🇨🇳 +86 China' },
  { code: '+852', label: '🇭🇰 +852 Hong Kong' },
  { code: '+60', label: '🇲🇾 +60 Malaysia' },
  { code: '+62', label: '🇮🇩 +62 Indonesia' },
  { code: '+63', label: '🇵🇭 +63 Philippines' },
  { code: '+92', label: '🇵🇰 +92 Pakistan' },
  { code: '+880', label: '🇧🇩 +880 Bangladesh' },
  { code: '+94', label: '🇱🇰 +94 Sri Lanka' },
  { code: '+27', label: '🇿🇦 +27 South Africa' },
  { code: '+20', label: '🇪🇬 +20 Egypt' },
  { code: '+90', label: '🇹🇷 +90 Turkey' },
  { code: '+55', label: '🇧🇷 +55 Brazil' },
  { code: '+52', label: '🇲🇽 +52 Mexico' },
];

const TITLES = ['Dr.', 'Prof.', 'Mr.', 'Ms.', 'Mrs.', 'Other'];

export default function RequestAccessForm() {
  const [title, setTitle] = useState('Dr.');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dial, setDial] = useState('+91');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [organization, setOrganization] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim() || !phone.trim() || !address.trim() || !city.trim() || !title.trim()) {
      toast.error('Please fill all required fields');
      return;
    }
    setLoading(true);
    try {
      await signupRequestSubmit({
        data: {
          full_name: fullName.trim(),
          email: email.trim(),
          phone_country_code: dial,
          phone_number: phone.trim(),
          address: address.trim(),
          city: city.trim(),
          title,
          organization: organization.trim() || null,
          notes: notes.trim() || null,
        },
      });
    } catch (e) {
      setLoading(false);
      toast.error(e instanceof Error ? e.message : 'Failed to send request');
      return;
    }
    setLoading(false);
    setSubmitted(true);
  };

  if (submitted) {
    return (
      <div className="text-center py-6 space-y-3">
        <CheckCircle2 className="w-12 h-12 mx-auto text-primary" />
        <h3 className="font-semibold text-lg">Request received</h3>
        <p className="text-sm text-muted-foreground">
          Thanks! An admin will review your request and email you next steps. You'll receive a secure link to set your password once approved.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1.5 col-span-1">
          <Label className="text-xs">Title *</Label>
          <Select value={title} onValueChange={setTitle}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{TITLES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 col-span-2">
          <Label className="text-xs">Full Name *</Label>
          <Input value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Priya Iyer" required />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Email *</Label>
        <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@clinic.com" required />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1.5 col-span-1">
          <Label className="text-xs">Code *</Label>
          <Select value={dial} onValueChange={setDial}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">
              {DIAL_CODES.map(d => <SelectItem key={d.code} value={d.code}>{d.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 col-span-2">
          <Label className="text-xs">Contact Number *</Label>
          <Input value={phone} onChange={e => setPhone(e.target.value.replace(/[^0-9\s-]/g, ''))} placeholder="9876543210" required />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Address *</Label>
        <Textarea value={address} onChange={e => setAddress(e.target.value)} placeholder="Street, building, area…" rows={2} required />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">City *</Label>
        <Input value={city} onChange={e => setCity(e.target.value)} placeholder="Mumbai" required />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Organization (optional)</Label>
        <Input value={organization} onChange={e => setOrganization(e.target.value)} placeholder="Clinic / Lab name" />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Anything else? (optional)</Label>
        <Textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Tell us what you'd like to do here" rows={2} />
      </div>

      <Button type="submit" className="w-full dental-gradient" disabled={loading}>
        {loading ? 'Sending…' : 'Request Access'}
      </Button>
      <p className="text-[10px] text-muted-foreground text-center">
        Submitting this form does not create an account. An admin reviews every request before access is granted.
      </p>
    </form>
  );
}