import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { lovable } from '@/integrations/lovable/index';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { toast } from 'sonner';
import SnaponLogo from '@/components/SnaponLogo';
import InstallAppPrompt from '@/components/InstallAppPrompt';
import { HelpCircle, LogIn, KeyRound, UserPlus, Mail } from 'lucide-react';
import { COUNTRIES, tzForCountry } from '@/lib/countries';
import RequestAccessForm from '@/components/auth/RequestAccessForm';
import { requestMagicLink } from '@/lib/magic-link.functions';

export default function Auth() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  // Captured at sign-up so every booking-link/calendar surface uses the
  // user's clinic timezone rather than the visitor browser's TZ.
  const browserTz = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'; }
    catch { return 'Asia/Kolkata'; }
  })();
  const tzOptions: string[] = (() => {
    try {
      // Intl.supportedValuesOf is available in all evergreen browsers we target.
      const list = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined;
      return list && list.length ? list : ['Asia/Kolkata', 'UTC', 'America/New_York', 'Europe/London', 'Asia/Dubai', 'Asia/Singapore'];
    } catch {
      return ['Asia/Kolkata', 'UTC', 'America/New_York', 'Europe/London', 'Asia/Dubai', 'Asia/Singapore'];
    }
  })();
  const [timezone, setTimezone] = useState<string>(browserTz);
  // Country picker drives default tz at sign-up. User can still expand
  // "Advanced" to override the IANA zone if their region differs.
  const [country, setCountry] = useState<string>('');
  const [showTzAdvanced, setShowTzAdvanced] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'signin' | 'signup'>('signin');
  const [mfaChallenge, setMfaChallenge] = useState<{ factorId: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [magicSending, setMagicSending] = useState(false);
  const [signupsEnabled, setSignupsEnabled] = useState<boolean>(true);
  const [externalRequestsEnabled, setExternalRequestsEnabled] = useState<boolean>(true);
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Honor ?next= so flows like /snap/:token can deep-link through Auth.
  const next = searchParams.get('next');
  const goNext = () => navigate(next && next.startsWith('/') ? next : '/');

  // Read the public signup gate flag (no auth required to read app_feature_flags).
  // If the flag is OFF, hide the Sign Up tab and show an invite-only message.
  useEffect(() => {
    let cancelled = false;
    supabase
      .from('app_feature_flags')
      .select('name, enabled')
      .in('name', ['signups_enabled', 'external_signup_requests_enabled'])
      .then(({ data }) => {
        if (cancelled || !data) return;
        const signups = data.find((d: any) => d.name === 'signups_enabled');
        const ext = data.find((d: any) => d.name === 'external_signup_requests_enabled');
        const signupsOn = signups ? signups.enabled !== false : true;
        const extOn = ext ? ext.enabled !== false : true;
        setSignupsEnabled(signupsOn || extOn);
        setExternalRequestsEnabled(extOn);
        if (!signupsOn && !extOn) setTab('signin');
      });
    return () => { cancelled = true; };
  }, []);

  // Step-up: an already signed-in admin sent here with ?mfa=1 (e.g. after a
  // Google or email-link sign-in) must pass the authenticator code.
  useEffect(() => {
    if (searchParams.get('mfa') !== '1') return;
    let cancelled = false;
    (async () => {
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session || cancelled) return;
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const totp = factors?.totp?.find(f => f.status === 'verified');
      if (totp && !cancelled) setMfaChallenge({ factorId: totp.id });
    })();
    return () => { cancelled = true; };
  }, [searchParams]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await signIn(email, password);
    if (error) {
      toast.error(error.message);
      setLoading(false);
      return;
    }
    // Note: root admin role is auto-granted by DB trigger on profile insert/update.
    // Check for MFA challenge
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const totp = factors?.totp?.[0];
    if (totp && totp.status === 'verified') {
      setMfaChallenge({ factorId: totp.id });
      setLoading(false);
      return;
    }
    goNext();
    setLoading(false);
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    setLoading(true);
    const { data: challenge, error: challengeErr } = await supabase.auth.mfa.challenge({ factorId: mfaChallenge.factorId });
    if (challengeErr) { toast.error(challengeErr.message); setLoading(false); return; }
    const { error: verifyErr } = await supabase.auth.mfa.verify({ factorId: mfaChallenge.factorId, challengeId: challenge.id, code: totpCode });
    if (verifyErr) { toast.error('Invalid code. Please try again.'); setLoading(false); return; }
    setMfaChallenge(null);
    goNext();
    setLoading(false);
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    try {
      // Preserve ?next= across the provider round-trip (used by MCP consent + deep links)
      const safeNext = next && next.startsWith('/') ? next : null;
      const result = await lovable.auth.signInWithOAuth('google', {
        redirect_uri: safeNext
          ? `${window.location.origin}/auth?next=${encodeURIComponent(safeNext)}`
          : window.location.origin,
      });
      if (result.error) {
        toast.error(result.error instanceof Error ? result.error.message : 'Google sign-in failed');
        setLoading(false);
        return;
      }
      if (result.redirected) return; // browser redirecting

      // Check if this user has a profile (was pre-registered by admin)
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase.from('profiles').select('user_id').eq('user_id', user.id).maybeSingle();
        if (!profile) {
          await supabase.auth.signOut();
          toast.error('Account not registered. Please contact your administrator.');
          setLoading(false);
          return;
        }
      }
      goNext();
    } catch {
      toast.error('Google sign-in failed');
    }
    setLoading(false);
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) { toast.error('Password must be at least 6 characters'); return; }
    if (!country) { toast.error('Please select your country'); return; }
    setLoading(true);
    const { error } = await signUp(email, password, displayName || undefined, timezone, country);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success('Account created! You can now sign in.');
      setTab('signin');
    }
    setLoading(false);
  };

  if (mfaChallenge) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="w-full max-w-md space-y-8">
          <div className="text-center space-y-2 flex flex-col items-center">
            <SnaponLogo size={48} showText={false} />
            <h1 className="text-2xl font-bold">Two-Factor Authentication</h1>
            <p className="text-muted-foreground text-sm">Enter the code from your authenticator app</p>
          </div>
          <Card className="border-border/50 shadow-lg">
            <CardContent className="pt-6">
              <form onSubmit={handleMfaVerify} className="space-y-4">
                <div className="space-y-2">
                  <Label>Verification Code</Label>
                  <Input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={6} placeholder="000000" value={totpCode} onChange={e => setTotpCode(e.target.value)} required autoFocus className="text-center text-lg tracking-widest" />
                </div>
                <Button type="submit" className="w-full dental-gradient" disabled={loading || totpCode.length < 6}>
                  {loading ? 'Verifying...' : 'Verify'}
                </Button>
                <button type="button" className="w-full text-xs text-muted-foreground hover:text-primary" onClick={() => { setMfaChallenge(null); supabase.auth.signOut(); }}>
                  Cancel
                </button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center space-y-2 flex flex-col items-center">
          <SnaponLogo size={48} showText={false} />
          <h1 className="text-3xl font-bold tracking-tight">
            Snap<span className="text-primary">on</span> Braces
          </h1>
          <p className="text-muted-foreground text-sm">Secure orthodontic case management</p>
        </div>

        <Card className="border-border/50 shadow-lg">
          <CardContent className="pt-6">
            <Tabs value={tab} onValueChange={v => setTab(v as 'signin' | 'signup')}>
              <TabsList className={`grid w-full ${signupsEnabled ? 'grid-cols-2' : 'grid-cols-1'} mb-4`}>
                <TabsTrigger value="signin">Sign In</TabsTrigger>
                {signupsEnabled && <TabsTrigger value="signup">{externalRequestsEnabled ? 'Request Access' : 'Sign Up'}</TabsTrigger>}
              </TabsList>
            </Tabs>

            {!signupsEnabled && (
              <div className="text-xs text-muted-foreground border-l-2 border-primary/40 pl-3 py-2 mb-3 bg-muted/40 rounded-r">
                Account creation is by invitation only. Contact your administrator to request access.
              </div>
            )}

            {tab === 'signin' ? (
              <div className="space-y-4">
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input id="email" type="email" placeholder="user@clinic.com" value={email} onChange={e => setEmail(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <Input id="password" type="password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} />
                  </div>
                  <Button type="submit" className="w-full dental-gradient" disabled={loading}>
                    {loading ? 'Please wait...' : 'Sign In'}
                  </Button>
                  <button
                    type="button"
                    className="w-full text-xs text-muted-foreground hover:text-primary hover:underline mt-1"
                    onClick={async () => {
                      if (!email) { toast.error('Enter your email first'); return; }
                      const { error } = await supabase.auth.resetPasswordForEmail(email, {
                        redirectTo: `${window.location.origin}/reset-password`,
                      });
                      if (error) toast.error(error.message);
                      else toast.success('Password reset email sent! Check your inbox.');
                    }}
                  >
                    Forgot Password?
                  </button>
                </form>

                {/* Emailed sign-in link — patients and external doctors only.
                    Eligibility is decided on the server; staff and admins are
                    refused there and always keep the password path. */}
                <button
                  type="button"
                  className="w-full text-xs text-muted-foreground hover:text-primary hover:underline"
                  disabled={magicSending}
                  onClick={async () => {
                    if (!email) { toast.error('Enter your email first'); return; }
                    setMagicSending(true);
                    try {
                      const res = await requestMagicLink({
                        data: { email, redirectTo: next && next.startsWith('/') ? next : '/' },
                      });
                      toast.success(res.message);
                    } catch {
                      toast.error('Could not send a link just now. Please try again.');
                    } finally {
                      setMagicSending(false);
                    }
                  }}
                >
                  {magicSending ? 'Sending link…' : 'Patient or visiting doctor? Email me a sign-in link'}
                </button>


                <div className="relative">
                  <Separator />
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-card px-2 text-xs text-muted-foreground">or</span>
                </div>

                <Button variant="outline" className="w-full gap-2" onClick={handleGoogleSignIn} disabled={loading}>
                  <svg className="w-4 h-4" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
                  Sign in with Google
                </Button>
              </div>
            ) : externalRequestsEnabled ? (
              <RequestAccessForm />
            ) : (
              <form onSubmit={handleSignUp} className="space-y-4">
                <div className="space-y-2">
                  <Label>Display Name</Label>
                  <Input placeholder="Dr. Smith" value={displayName} onChange={e => setDisplayName(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input type="email" placeholder="user@clinic.com" value={email} onChange={e => setEmail(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label>Password</Label>
                  <Input type="password" placeholder="Min 6 characters" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} />
                </div>
                <div className="space-y-2">
                  <Label>Country</Label>
                  <SearchableSelect
                    value={country}
                    onValueChange={(v) => {
                      setCountry(v);
                      const tz = tzForCountry(v);
                      if (tz) setTimezone(tz);
                    }}
                    options={COUNTRIES.map(c => ({ value: c.code, label: c.name, keywords: c.code }))}
                    placeholder="Select your country"
                    searchPlaceholder="Search countries…"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Sets your default timezone so booking links and appointments display in your local time.
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Timezone <span className="text-muted-foreground">({timezone})</span></Label>
                    <button
                      type="button"
                      className="text-[10px] text-primary hover:underline"
                      onClick={() => setShowTzAdvanced(s => !s)}
                    >
                      {showTzAdvanced ? 'Hide' : 'Override'}
                    </button>
                  </div>
                  {showTzAdvanced && (
                  <SearchableSelect
                    value={timezone}
                    onValueChange={setTimezone}
                    options={tzOptions.map(tz => ({ value: tz, label: tz }))}
                    placeholder="Select your timezone"
                    searchPlaceholder="Search timezones…"
                  />
                  )}
                </div>
                <Button type="submit" className="w-full dental-gradient" disabled={loading}>
                  {loading ? 'Creating account...' : 'Create Account'}
                </Button>
              </form>
            )}

      </CardContent>
        </Card>
      </div>

      {/* Install prompt only on the public login screen */}
      <InstallAppPrompt />

      {/* Floating help button — visible even when signed-out, opens inline dialog (no auth required) */}
      <Button
        variant="outline"
        size="icon"
        className="fixed bottom-4 right-4 rounded-full shadow-lg h-11 w-11 backdrop-blur-xl bg-card/90 border-border/60 z-50"
        onClick={() => setHelpOpen(true)}
        title="Help & getting started"
        aria-label="Help & getting started"
      >
        <HelpCircle className="w-5 h-5" />
      </Button>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-primary" /> Getting Started
            </DialogTitle>
            <DialogDescription>
              The full role-based manual is available after you sign in.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <LogIn className="w-4 h-4 mt-0.5 text-primary shrink-0" />
              <div>
                <div className="font-medium">Sign in</div>
                <p className="text-muted-foreground text-xs">Use the email and password provided by your administrator, or continue with Google if your account was pre-registered.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <KeyRound className="w-4 h-4 mt-0.5 text-primary shrink-0" />
              <div>
                <div className="font-medium">Forgot password</div>
                <p className="text-muted-foreground text-xs">Enter your email above, then click "Forgot Password?" to receive a reset link.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <UserPlus className="w-4 h-4 mt-0.5 text-primary shrink-0" />
              <div>
                <div className="font-medium">No account?</div>
                <p className="text-muted-foreground text-xs">Accounts are created by administrators. Contact your clinic or lab admin to be invited.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail className="w-4 h-4 mt-0.5 text-primary shrink-0" />
              <div>
                <div className="font-medium">Need more help?</div>
                <p className="text-muted-foreground text-xs">After signing in, click the <span className="font-medium">?</span> icon in the top bar for the role-aware manual tailored to your access.</p>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
