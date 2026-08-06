/**
 * Public aligner confirmation page (no auth required).
 * Validates token via edge fn, lets patient confirm change date in 2 clicks.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from '@/lib/router-compat';
import { Loader2, CheckCircle2, AlertCircle, Camera, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import AlignerProgressRing from '@/components/aligner/AlignerProgressRing';

interface TokenInfo { aligner_number: number; due_date: string; total_aligners: number; current_aligner_number: number; patient_name: string; }

export default function AlignerConfirm() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [info, setInfo] = useState<TokenInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [photo, setPhoto] = useState<{ b64: string; mime: string; preview: string } | null>(null);

  useEffect(() => {
    if (!token) { setError('Missing token'); setLoading(false); return; }
    (async () => {
      const { data, error } = await supabase.functions.invoke('aligner-confirm-token', { body: { action: 'inspect', token } });
      if (error || data?.error) setError(data?.error || error?.message || 'Invalid link');
      else setInfo(data as TokenInfo);
      setLoading(false);
    })();
  }, [token]);

  const onPickPhoto = (file: File | null) => {
    if (!file) { setPhoto(null); return; }
    if (file.size > 6 * 1024 * 1024) { setError('Photo too large (max 6MB)'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setPhoto({ b64: result.split(',')[1] || '', mime: file.type || 'image/jpeg', preview: result });
    };
    reader.readAsDataURL(file);
  };

  const confirm = async () => {
    setSaving(true);
    const { data, error } = await supabase.functions.invoke('aligner-confirm-token', {
      body: { action: 'confirm', token, date, photo_base64: photo?.b64, photo_mime: photo?.mime },
    });
    setSaving(false);
    if (error || data?.error) setError(data?.error || error?.message || 'Could not confirm');
    else setDone(true);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md">
        <CardHeader><CardTitle>Confirm aligner change</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {loading && <div className="flex items-center text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin mr-2" />Loading…</div>}
          {error && <div className="flex items-center text-destructive"><AlertCircle className="h-4 w-4 mr-2" />{error}</div>}
          {done && <div className="flex flex-col items-center gap-2 py-4 text-center"><CheckCircle2 className="h-10 w-10 text-primary" /><p className="font-medium">Thank you — your change has been recorded.</p><p className="text-xs text-muted-foreground">You can close this page.</p></div>}
          {info && !done && (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <AlignerProgressRing current={info.aligner_number} total={info.total_aligners} />
                <div>
                  <p className="text-sm font-medium">{info.patient_name}</p>
                  <p className="text-xs text-muted-foreground">Aligner #{info.aligner_number} · was due {info.due_date}</p>
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Date you changed (defaults to today)</label>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Optional: add a selfie wearing the new aligner</label>
                {photo ? (
                  <div className="relative mt-1">
                    <img src={photo.preview} alt="Aligner proof" className="w-full rounded-md border max-h-56 object-contain bg-muted" />
                    <Button size="icon" variant="secondary" className="absolute top-1 right-1 h-7 w-7" onClick={() => setPhoto(null)}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <label className="mt-1 flex items-center justify-center gap-2 border border-dashed rounded-md py-3 cursor-pointer hover:bg-muted/40 text-xs text-muted-foreground">
                    <Camera className="h-4 w-4" />
                    Take or upload a photo
                    <input type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => onPickPhoto(e.target.files?.[0] || null)} />
                  </label>
                )}
              </div>
              <Button className="w-full" onClick={confirm} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                Confirm change
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
