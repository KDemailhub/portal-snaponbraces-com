import { useState, useEffect } from 'react';
import { useSearchParams } from '@/lib/router-compat';
import { useServerFn } from '@tanstack/react-start';
import { processEmailUnsubscribe } from '@/lib/handle-email-unsubscribe.functions';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import SnaponLogo from '@/components/SnaponLogo';
import { CheckCircle, XCircle, Loader2 } from 'lucide-react';

type Status = 'loading' | 'valid' | 'already' | 'invalid' | 'success' | 'error';

export default function Unsubscribe() {
  const processUnsubscribe = useServerFn(processEmailUnsubscribe);
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [status, setStatus] = useState<Status>('loading');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!token) { setStatus('invalid'); return; }
    const validate = async () => {
      try {
        const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/handle-email-unsubscribe?token=${token}`;
        const res = await fetch(url, { headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY } });
        const data = await res.json();
        if (data.valid === false && data.reason === 'already_unsubscribed') setStatus('already');
        else if (data.valid) setStatus('valid');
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
      else if (data?.reason === 'already_unsubscribed') setStatus('already');
      else setStatus('error');
    } catch {
      setStatus('error');
    }
    setProcessing(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center flex flex-col items-center">
          <SnaponLogo size={48} showText={false} />
          <h1 className="text-2xl font-bold mt-4">Email Preferences</h1>
        </div>
        <Card className="border-border/50 shadow-lg">
          <CardContent className="pt-6 text-center space-y-4">
            {status === 'loading' && <Loader2 className="w-8 h-8 animate-spin mx-auto text-muted-foreground" />}
            {status === 'valid' && (
              <>
                <p className="text-sm text-muted-foreground">Would you like to unsubscribe from email notifications?</p>
                <Button onClick={handleUnsubscribe} disabled={processing} variant="destructive">
                  {processing ? 'Processing...' : 'Confirm Unsubscribe'}
                </Button>
              </>
            )}
            {status === 'success' && (
              <>
                <CheckCircle className="w-10 h-10 text-green-500 mx-auto" />
                <p className="text-sm font-medium">Successfully unsubscribed</p>
                <p className="text-xs text-muted-foreground">You will no longer receive notification emails.</p>
              </>
            )}
            {status === 'already' && (
              <>
                <CheckCircle className="w-10 h-10 text-muted-foreground mx-auto" />
                <p className="text-sm font-medium">Already unsubscribed</p>
                <p className="text-xs text-muted-foreground">This email has already been unsubscribed.</p>
              </>
            )}
            {status === 'invalid' && (
              <>
                <XCircle className="w-10 h-10 text-destructive mx-auto" />
                <p className="text-sm font-medium">Invalid or expired link</p>
                <p className="text-xs text-muted-foreground">This unsubscribe link is no longer valid.</p>
              </>
            )}
            {status === 'error' && (
              <>
                <XCircle className="w-10 h-10 text-destructive mx-auto" />
                <p className="text-sm font-medium">Something went wrong</p>
                <p className="text-xs text-muted-foreground">Please try again later.</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
