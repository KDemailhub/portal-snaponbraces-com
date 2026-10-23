/**
 * Public consent verification page — `/v/:id`.
 * Anyone (no login) can confirm that a signed consent exists, see the
 * signer name, signed timestamp, and the SHA-256 content hash. The PII
 * stays server-side; only minimal fields are exposed via the
 * `verify_signed_consent` security-definer RPC.
 */
import { useEffect, useState } from 'react';
import { useParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { ShieldCheck, ShieldAlert, Loader2 } from 'lucide-react';
import { format } from 'date-fns';

interface Verified {
  id: string;
  template_name: string;
  signer_name: string;
  signed_by_guardian?: boolean;
  guardian_relationship?: string | null;
  signed_at: string;
  content_hash: string;
  tier: number;
  otp_method?: string;
  verified: true;
}

export default function PublicConsentVerify() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Verified | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data: res, error: e } = await supabase.rpc('verify_signed_consent', { _id: id });
      if (e || !res) { setError('Could not verify this signature.'); setLoading(false); return; }
      setData(res as unknown as Verified);
      setLoading(false);
    })();
  }, [id]);

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-background p-6">
        <Card className="max-w-md w-full p-6 text-center space-y-3">
          <ShieldAlert className="w-12 h-12 text-destructive mx-auto" />
          <h1 className="text-xl font-semibold">Signature not found</h1>
          <p className="text-sm text-muted-foreground">
            We couldn't verify a signature with this ID. Please double-check the link.
          </p>
        </Card>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-background p-6">
      <Card className="max-w-lg w-full p-6 space-y-5">
        <header className="text-center space-y-2">
          <ShieldCheck className="w-12 h-12 text-success mx-auto" />
          <h1 className="text-xl font-bold">Signature verified</h1>
          <p className="text-xs text-muted-foreground">
            This consent was electronically signed and stored as a tamper-evident record on
            <span className="font-medium text-foreground"> portal.snaponbraces.com</span>.
          </p>
        </header>

        <dl className="text-sm space-y-2 border-t pt-4">
          <Row label="Document" value={data.template_name} />
          <Row label="Signed by" value={data.signed_by_guardian ? `${data.signer_name} (${data.guardian_relationship || 'parent / guardian'}, on the patient's behalf)` : data.signer_name} />
          <Row label="Signed on" value={format(new Date(data.signed_at), 'dd/MM/yyyy HH:mm')} />
          <Row label="Verification" value={data.otp_method === 'email' ? 'Email code verified' : data.otp_method === 'none' ? 'Witnessed signature — no email verification' : data.otp_method === 'portal' ? 'Signed by the patient in their own portal login' : 'Legacy verification method not established'} />
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Content hash (SHA-256)</dt>
            <dd className="font-mono text-[11px] break-all bg-muted p-2 rounded mt-1">{data.content_hash}</dd>
          </div>
        </dl>

        <p className="text-[11px] text-muted-foreground text-center">
          Snap-on Braces · portal.snaponbraces.com · ID {data.id}
        </p>
      </Card>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground shrink-0">{label}</dt>
      <dd className="text-sm font-medium text-right">{value}</dd>
    </div>
  );
}
