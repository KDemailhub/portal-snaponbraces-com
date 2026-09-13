import { useState, useEffect } from 'react';
import { useSearchParams } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Save, User, ShieldCheck, Loader2, KeyRound, Mail } from 'lucide-react';
import MyBookingPreferences from '@/components/booking/MyBookingPreferences';
import BlackoutsManager from '@/components/booking/BlackoutsManager';
import DeviceSessionsCard from '@/components/DeviceSessionsCard';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import { COUNTRIES, tzForCountry } from '@/lib/countries';

export default function Profile() {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const [searchParams] = useSearchParams();
  const enrollMfaForced = searchParams.get('enroll_mfa') === '1';
  const [displayName, setDisplayName] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [timezone, setTimezone] = useState<string>('Asia/Kolkata');
  const [country, setCountry] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // MFA state
  const [mfaEnrolled, setMfaEnrolled] = useState(false);
  const [mfaLoading, setMfaLoading] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaUri, setMfaUri] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  // Password change state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [confirmUnenrollOpen, setConfirmUnenrollOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    supabase.from('profiles').select('*').eq('user_id', user.id).single().then(({ data }) => {
      if (data) {
        setDisplayName(data.display_name || '');
        setClinicName(data.clinic_name || '');
        if ((data as any).timezone) setTimezone((data as any).timezone);
        if ((data as any).country) setCountry((data as any).country);
      }
    });

    // Check MFA status
    if (isAdmin) {
      setMfaLoading(true);
      supabase.auth.mfa.listFactors().then(({ data }) => {
        const totp = data?.totp || [];
        setMfaEnrolled(totp.some(f => f.status === 'verified'));
        setMfaLoading(false);
      });
    }
  }, [user, isAdmin]);

  // Auto-start enrollment when the admin was redirected here by the MFA gate.
  useEffect(() => {
    if (enrollMfaForced && isAdmin && !mfaLoading && !mfaEnrolled && !qrCode && !enrolling) {
      startMfaEnroll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrollMfaForced, isAdmin, mfaLoading, mfaEnrolled]);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: displayName, clinic_name: clinicName, timezone, country: country || null } as never)
      .eq('user_id', user.id);
    if (!error) toast.success('Profile updated');
    else toast.error('Failed to update profile');
    setSaving(false);
  };

  const changePassword = async () => {
    if (!newPassword || newPassword.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    setChangingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      toast.success('Password updated successfully');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      toast.error(err.message || 'Failed to change password');
    }
    setChangingPassword(false);
  };

  const requestResetLink = async () => {
    if (!user?.email) {
      toast.error('No email associated with this account');
      return;
    }
    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      toast.success('Password reset link sent to your email');
    } catch (err: any) {
      toast.error(err.message || 'Failed to send reset link');
    }
    setSendingReset(false);
  };

  const startMfaEnroll = async () => {
    setEnrolling(true);
    try {
      // Clean up any stale unverified factors from prior aborted attempts —
      // otherwise enroll() returns mfa_factor_name_conflict (422).
      try {
        const { data: existing } = await supabase.auth.mfa.listFactors();
        const stale = (existing?.all || []).filter((f: any) => f.factor_type === 'totp' && f.status !== 'verified');
        for (const f of stale) {
          try { await supabase.auth.mfa.unenroll({ factorId: f.id }); } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
      const friendlyName = `Authenticator App ${new Date().toISOString().slice(0, 16)}`;
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName });
      if (error) throw error;
      setQrCode(data.totp.qr_code);
      setMfaSecret((data.totp as any).secret || null);
      setMfaUri((data.totp as any).uri || null);
      setFactorId(data.id);
    } catch (err: any) {
      toast.error(err.message || 'Failed to start MFA enrollment');
    }
    setEnrolling(false);
  };

  const verifyMfa = async () => {
    if (!factorId || !verifyCode) return;
    setVerifying(true);
    try {
      const { data: challenge, error: challengeErr } = await supabase.auth.mfa.challenge({ factorId });
      if (challengeErr) throw challengeErr;
      const { error: verifyErr } = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.id, code: verifyCode });
      if (verifyErr) throw verifyErr;
      setMfaEnrolled(true);
      setQrCode(null);
      setMfaSecret(null);
      setMfaUri(null);
      setFactorId(null);
      setVerifyCode('');
      toast.success('Two-factor authentication enabled!');
    } catch (err: any) {
      toast.error(err.message || 'Verification failed. Please try again.');
    }
    setVerifying(false);
  };

  const unenrollMfa = async () => {
    try {
      const { data } = await supabase.auth.mfa.listFactors();
      const verifiedFactor = data?.totp?.find(f => f.status === 'verified');
      if (verifiedFactor) {
        const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedFactor.id });
        if (error) throw error;
        setMfaEnrolled(false);
        toast.success('Two-factor authentication disabled');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to disable MFA');
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="My Profile" />
      <main className="container mx-auto px-4 py-6 max-w-lg space-y-6">
        {enrollMfaForced && isAdmin && !mfaEnrolled && (
          <Card className="border-warning/30 bg-warning">
            <CardContent className="pt-4 text-sm">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-5 h-5 text-warning mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-warning">Two-factor authentication required</div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Your administrator has required MFA for admin accounts. Complete enrollment below to continue using the application.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader className="items-center">
            <Avatar className="w-16 h-16">
              <AvatarFallback><User className="w-8 h-8" /></AvatarFallback>
            </Avatar>
            <CardTitle>{displayName || user?.email}</CardTitle>
            <CardDescription>{user?.email}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2"><Label>Display Name</Label><Input value={displayName} onChange={e => setDisplayName(e.target.value)} /></div>
            <div className="space-y-2"><Label>Clinic Name</Label><Input value={clinicName} onChange={e => setClinicName(e.target.value)} /></div>
            <div className="space-y-2">
              <Label>Country</Label>
              <Select
                value={country}
                onValueChange={(v) => {
                  setCountry(v);
                  const tz = tzForCountry(v);
                  if (tz) setTimezone(tz);
                }}
              >
                <SelectTrigger><SelectValue placeholder="Select your country" /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {COUNTRIES.map(c => (
                    <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground">Selecting a country auto-fills your timezone.</p>
            </div>
            <div className="space-y-2">
              <Label>Timezone</Label>
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {((): string[] => {
                    try {
                      const list = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined;
                      return list && list.length ? list : ['Asia/Kolkata', 'UTC', 'America/New_York', 'Europe/London', 'Asia/Dubai', 'Asia/Singapore'];
                    } catch {
                      return ['Asia/Kolkata', 'UTC', 'America/New_York', 'Europe/London', 'Asia/Dubai', 'Asia/Singapore'];
                    }
                  })().map(tz => <SelectItem key={tz} value={tz}>{tz}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground">Used by booking links and the calendar to display times in your clinic's local time.</p>
            </div>
            <Button onClick={save} disabled={saving} className="w-full gap-2"><Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save'}</Button>
          </CardContent>
        </Card>

        {/* Devices this account is signed in on, with self-service sign-out */}
        <DeviceSessionsCard />

        {/* Booking preferences */}
        <MyBookingPreferences />
        <BlackoutsManager />


        {/* Password Management - All Users */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-primary" />
              <CardTitle className="text-base">Password</CardTitle>
            </div>
            <CardDescription>
              Change your password or request a reset link via email.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>New Password</Label>
              <Input
                type="password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="Enter new password (min 6 chars)"
              />
            </div>
            <div className="space-y-2">
              <Label>Confirm New Password</Label>
              <Input
                type="password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
              />
            </div>
            <Button onClick={changePassword} disabled={changingPassword || !newPassword} className="w-full gap-2">
              <KeyRound className="w-4 h-4" />
              {changingPassword ? 'Changing...' : 'Change Password'}
            </Button>
            <div className="relative">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
              <div className="relative flex justify-center text-xs uppercase"><span className="bg-card px-2 text-muted-foreground">or</span></div>
            </div>
            <Button variant="outline" onClick={requestResetLink} disabled={sendingReset} className="w-full gap-2">
              <Mail className="w-4 h-4" />
              {sendingReset ? 'Sending...' : 'Send Reset Link to My Email'}
            </Button>
          </CardContent>
        </Card>

        {/* MFA Section - Admin Only */}
        {isAdmin && (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-primary" />
                <CardTitle className="text-base">Two-Factor Authentication</CardTitle>
              </div>
              <CardDescription>
                Add an extra layer of security to your admin account using an authenticator app.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {mfaLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" /> Checking MFA status...
                </div>
              ) : mfaEnrolled ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm text-success">
                    <ShieldCheck className="w-4 h-4" /> Two-factor authentication is enabled
                  </div>
                  <Button variant="outline" size="sm" className="text-destructive" onClick={() => setConfirmUnenrollOpen(true)}>
                    Disable 2FA
                  </Button>
                </div>
              ) : qrCode ? (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.):
                  </p>
                  <div className="flex justify-center">
                    <img src={qrCode} alt="MFA QR Code" className="w-48 h-48 rounded-lg border" />
                  </div>
                  {(mfaSecret || mfaUri) && (
                    <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-xs">
                      <p className="text-muted-foreground">
                        Can't scan? Enter this key manually in your authenticator app:
                      </p>
                      {mfaSecret && (
                        <div className="flex items-center gap-2">
                          <code className="flex-1 font-mono break-all select-all bg-background rounded px-2 py-1">{mfaSecret}</code>
                          <Button type="button" size="sm" variant="outline"
                            onClick={() => { navigator.clipboard.writeText(mfaSecret); toast.success('Secret copied'); }}>
                            Copy
                          </Button>
                        </div>
                      )}
                      {mfaUri && (
                        <div className="flex items-center gap-2">
                          <a href={mfaUri} className="flex-1 truncate text-primary underline" title={mfaUri}>otpauth link</a>
                          <Button type="button" size="sm" variant="outline"
                            onClick={() => { navigator.clipboard.writeText(mfaUri); toast.success('Link copied'); }}>
                            Copy
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label>Enter 6-digit verification code</Label>
                    <Input
                      value={verifyCode}
                      onChange={e => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      maxLength={6}
                      className="text-center text-lg tracking-widest"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={verifyMfa} disabled={verifying || verifyCode.length !== 6} className="flex-1">
                      {verifying ? 'Verifying...' : 'Verify & Enable'}
                    </Button>
                    <Button variant="ghost" onClick={() => { setQrCode(null); setMfaSecret(null); setMfaUri(null); setFactorId(null); setVerifyCode(''); }}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button onClick={startMfaEnroll} disabled={enrolling} variant="outline" className="gap-2">
                  <ShieldCheck className="w-4 h-4" />
                  {enrolling ? 'Setting up...' : 'Enable Two-Factor Authentication'}
                </Button>
              )}
            </CardContent>
          </Card>
        )}
      </main>
      <ConfirmDialog
        open={confirmUnenrollOpen}
        onOpenChange={setConfirmUnenrollOpen}
        title="Disable two-factor authentication?"
        description="This reduces account security. You can re-enable it any time."
        confirmLabel="Disable 2FA"
        destructive
        onConfirm={unenrollMfa}
      />
    </div>
  );
}
