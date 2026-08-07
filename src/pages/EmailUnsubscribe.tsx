import { useState, useEffect } from 'react';
import { useSearchParams } from '@/lib/router-compat';
import { useServerFn } from '@tanstack/react-start';
import { processEmailUnsubscribe } from '@/lib/handle-email-unsubscribe.functions';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CheckCircle, XCircle, Loader2, MailX } from 'lucide-react';
import SnaponLogo from '@/components/SnaponLogo';

type Status = 'loading' | 'valid' | 'already_unsubscribed' | 'invalid' | 'success' | 'error';

export default function EmailUnsubscribe() {
  const processUnsubscribe = useServerFn(processEmailUnsubscribe);
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [status, setStatus] = useState<Status>('loading');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!token) { setStatus('invalid'); return; }

    const validate = async () => {
      try {
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        const res = await fetch(`${supabaseUrl}/functions/v1/handle-email-unsubscribe?token=${token}`, {
          headers: { apikey: anonKey },
        });
        const data = await res.json();
        if (res.ok && data.valid) setStatus('valid');
        else if (data.reason === 'already_unsubscribed') setStatus('already_unsubscribed');
        else setStatus('invalid');
      } catch {
        setStatus('invalid');
      }
    };
    validate();
  }, [token]);

  const handleUnsubscribe = async () => {
    if (!token) return;
    setProcessing(true);
    try {
      const data = await processUnsubscribe({ data: { token } });
      if (data?.success) setStatus('success');
      else if (data?.reason === 'already_unsubscribed') setStatus('already_unsubscribed');
      else setStatus('error');
    } catch {
      setStatus('error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <SnaponLogo />
          </div>
          <CardTitle className="text-lg">Email Preferences</CardTitle>
        </CardHeader>
        <CardContent className="text-center space-y-4">
          {status === 'loading' && (
            <div className="flex flex-col items-center gap-2">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Validating...</p>
            </div>
          )}
          {status === 'valid' && (
            <>
              <MailX className="h-12 w-12 mx-auto text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Click below to unsubscribe from notification emails. You will still receive essential account emails.
              </p>
              <Button onClick={handleUnsubscribe} disabled={processing} variant="destructive" className="w-full">
                {processing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Confirm Unsubscribe
              </Button>
            </>
          )}
          {status === 'success' && (
            <>
              <CheckCircle className="h-12 w-12 mx-auto text-green-500" />
              <p className="text-sm font-medium">You have been unsubscribed.</p>
              <p className="text-xs text-muted-foreground">You won't receive notification emails anymore.</p>
            </>
          )}
          {status === 'already_unsubscribed' && (
            <>
              <CheckCircle className="h-12 w-12 mx-auto text-muted-foreground" />
              <p className="text-sm font-medium">Already unsubscribed</p>
              <p className="text-xs text-muted-foreground">This email was previously unsubscribed.</p>
            </>
          )}
          {status === 'invalid' && (
            <>
              <XCircle className="h-12 w-12 mx-auto text-destructive" />
              <p className="text-sm font-medium">Invalid or expired link</p>
              <p className="text-xs text-muted-foreground">This unsubscribe link is no longer valid.</p>
            </>
          )}
          {status === 'error' && (
            <>
              <XCircle className="h-12 w-12 mx-auto text-destructive" />
              <p className="text-sm font-medium">Something went wrong</p>
              <p className="text-xs text-muted-foreground">Please try again later.</p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
