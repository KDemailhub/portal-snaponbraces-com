/**
 * SnapCapture — entry point for the doctor "snap & capture" workflow.
 *
 * Flow:
 *   1. Phone (or in-app) opens /snap/:token
 *   2. Public RPC resolve_capture_token → patient_id (only id is returned)
 *   3. If signed out, redirect to /auth?next=/snap/:token (clinical writes
 *      always require an authenticated user — never anonymous)
 *   4. Once authenticated and patient resolved, open QuickCaptureSheet
 *      pre-locked to that patient. The sheet already handles voice → text,
 *      photo / doc upload, labels, and inbox routing. From the inbox the
 *      user runs the existing AI parser to convert into findings + plan +
 *      events with one tap (the "Apply" review surface).
 */
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import QuickCaptureSheet from '@/components/quick-capture/QuickCaptureSheet';
import { Loader2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function SnapCapture() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [patientId, setPatientId] = useState<string | null>(null);
  const [patientName, setPatientName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Step 1: resolve token → patient id (works without login)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!token) { setError('Missing capture token'); setResolving(false); return; }
      try {
        const { data, error } = await supabase.rpc('resolve_capture_token', { _token: token });
        if (cancelled) return;
        if (error) throw error;
        if (!data) { setError('This capture link is no longer active.'); setResolving(false); return; }
        setPatientId(data as string);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not open capture');
      } finally {
        if (!cancelled) setResolving(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  // Step 2: bounce to /auth with next= back to here when signed out
  useEffect(() => {
    if (authLoading) return;
    if (!user && patientId) {
      navigate(`/auth?next=${encodeURIComponent(`/snap/${token}`)}`, { replace: true });
    }
  }, [authLoading, user, patientId, token, navigate]);

  // Step 3: once we have user + patient, fetch name and open the sheet
  useEffect(() => {
    if (!user || !patientId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('patients')
        .select('patient_name')
        .eq('id', patientId)
        .maybeSingle();
      if (cancelled) return;
      setPatientName(data?.patient_name ?? null);
      setSheetOpen(true);
    })();
    return () => { cancelled = true; };
  }, [user, patientId]);

  // When the sheet closes, send the user to the patient detail so they can
  // review the capture in the inbox and apply AI extraction.
  const handleSheetChange = (v: boolean) => {
    setSheetOpen(v);
    if (!v && patientId) navigate(`/patient/${patientId}`, { replace: true });
  };

  if (resolving || authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <div className="max-w-sm text-center space-y-3">
          <AlertCircle className="h-8 w-8 text-destructive mx-auto" />
          <h1 className="text-lg font-semibold">Capture unavailable</h1>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={() => navigate('/')}>Go home</Button>
        </div>
      </div>
    );
  }

  if (!user || !patientId) return null;

  return (
    <div className="min-h-screen bg-background">
      <div className="p-6 max-w-md mx-auto text-center space-y-2">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">Snap capture</p>
        <h1 className="text-lg font-semibold">{patientName ?? 'Patient'}</h1>
        <p className="text-xs text-muted-foreground">
          Dictate, snap intra-oral / X-ray photos, or attach a referral. Saved
          to your inbox — review and apply to findings, plan, or events.
        </p>
      </div>
      <QuickCaptureSheet
        open={sheetOpen}
        onOpenChange={handleSheetChange}
        lockedPatient={{ id: patientId, patient_name: patientName ?? 'Patient' }}
      />
    </div>
  );
}
