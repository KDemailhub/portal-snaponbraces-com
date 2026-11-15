import { useEffect, useState } from 'react';
import CompanionRecordMedia from '@/components/CompanionRecordMedia';
import { useParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import RichTextEditor from '@/components/RichTextEditor';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Calendar, Clock, MapPin, Camera, MessageSquare, Loader2, CheckCircle2, AlertCircle, Download, Languages, TimerReset, ImagePlus, CalendarClock, FileText } from 'lucide-react';
import { differenceInCalendarDays, format } from 'date-fns';
import { toast } from 'sonner';
import RequestAppointmentChangeDialog from '@/components/appointments/RequestAppointmentChangeDialog';
import SnaponLogo from '@/components/SnaponLogo';
import BookingCalendarPanel from '@/components/booking/BookingCalendarPanel';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import WatermarkedImage, { primeBrandingCache } from '@/components/WatermarkedImage';
import BurstCameraDialog from '@/components/quick-capture/BurstCameraDialog';
import { companionCounterRespond } from '@/lib/appointment-companion-counter-respond.functions';
import { mintCompanionBookingLink } from '@/lib/appointment-companion-mint-booking-link.functions';
import { portalPhotoUpload, portalSignPaths } from '@/lib/portal-photo-upload.functions';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { friendlyError } from '@/lib/friendly-error';

interface AlignerStage {
  aligner_number: number;
  due_date: string;
  confirmed_at: string | null;
  confirmed_via: string | null;
  notes: string | null;
}
interface AlignerInfo {
  id: string;
  arch: string; status: string;
  current_aligner_number: number; total_aligners: number;
  days_per_aligner: number;
  start_date?: string;
  next_change_at: string | null;
  next_pending_aligner_number?: number;
  previous_aligner_number?: number;
  last_change_at?: string | null;
  schedule?: AlignerStage[];
}
interface PortalAppt {
  id: string;
  appointment_date: string;
  start_time: string | null;
  duration_minutes: number | null;
  start_at: string;
  kind: string;
  location: string | null;
  status: string;
  has_pending_change?: boolean;
  pending_change?: {
    id: string;
    request_type: 'reschedule' | 'cancel';
    status: 'pending' | 'counter_proposed';
    proposed_start: string | null;
    counter_start: string | null;
    decision_note: string | null;
  } | null;
}
interface CompanionSections {
  messaging?: boolean; photos?: boolean; aligner?: boolean; appointments?: boolean; records?: boolean;
  consents?: boolean; balance?: boolean;
}

/** Extras are served by a separate section-gated lookup (both default OFF). */
interface PortalExtras {
  sections?: { consents?: boolean; balance?: boolean };
  consents?: Array<{ id: string; template_name: string; status: string | null; created_at: string }> | null;
  balance?: { invoiced: number; paid: number; outstanding: number; open_count: number } | null;
}
interface BrandingInfo {
  logo_url: string | null;
  watermark_text: string;
  watermark_opacity: number;
  watermark_position: string;
  allow_companion_download: boolean;
}
interface PortalData {
  patient: { id: string; name: string };
  companion_sections?: CompanionSections;
  branding?: BrandingInfo | null;
  next_appointment: PortalAppt | null;
  upcoming_appointments?: PortalAppt[] | null;
  current_phase: { name: string; status: string } | null;
  aligner: AlignerInfo | null;
  aligners?: AlignerInfo[] | null;
  photos: Array<{ id: string; url: string; note: string | null; created_at: string }> | null;
  aligner_photos?: Array<{ id: string; url: string; stage_no: number | null; arch: string | null; source: string; created_at: string }> | null;
  records?: Array<{ id: string; title: string; description: string | null; url: string | null; shared_at: string | null; kind?: string | null; mime_type?: string | null }> | null;
  journey: Array<{ id: string; kind: string; current_stage: string | null; status: string; started_at: string }> | null;
}

const copy = {
  en: { welcome: 'Welcome', install: 'Install mini-app', current: 'Current treatment phase', appointment: 'Next appointment', request: 'Request an appointment', journey: 'Your treatment journey', message: 'Message your clinic', send: 'Send', photo: 'Upload progress photo', note: 'Short note for your clinic', upload: 'Upload photo', secure: 'Secure private link from your clinic', aligner: 'Aligner change', dueToday: 'Due today', overdue: 'days overdue', daysLeft: 'days left' },
  hi: { welcome: 'स्वागत है', install: 'मिनी ऐप इंस्टॉल करें', current: 'वर्तमान उपचार चरण', appointment: 'अगली अपॉइंटमेंट', request: 'अपॉइंटमेंट मांगें', journey: 'आपकी उपचार यात्रा', message: 'क्लिनिक को संदेश', send: 'भेजें', photo: 'प्रोग्रेस फोटो अपलोड करें', note: 'क्लिनिक के लिए छोटा नोट', upload: 'फोटो अपलोड करें', secure: 'आपके क्लिनिक से सुरक्षित निजी लिंक', aligner: 'अलाइनर बदलाव', dueToday: 'आज बदलना है', overdue: 'दिन देर', daysLeft: 'दिन बाकी' },
  gu: { welcome: 'સ્વાગત છે', install: 'મિની એપ ઇન્સ્ટોલ કરો', current: 'હાલનો સારવાર તબક્કો', appointment: 'આગામી અપોઇન્ટમેન્ટ', request: 'અપોઇન્ટમેન્ટ માગો', journey: 'તમારી સારવાર યાત્રા', message: 'ક્લિનિકને સંદેશ', send: 'મોકલો', photo: 'પ્રોગ્રેસ ફોટો અપલોડ કરો', note: 'ક્લિનિક માટે ટૂંકી નોંધ', upload: 'ફોટો અપલોડ કરો', secure: 'તમારા ક્લિનિક તરફથી સુરક્ષિત ખાનગી લિંક', aligner: 'અલાઇનર બદલવું', dueToday: 'આજે બદલવાનું', overdue: 'દિવસ મોડું', daysLeft: 'દિવસ બાકી' },
} as const;

export default function PatientPortalPublic() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [photoNote, setPhotoNote] = useState('');
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [burstOpen, setBurstOpen] = useState(false);
  const [apptDate, setApptDate] = useState('');
  const [apptNote, setApptNote] = useState('');
  const [apptSent, setApptSent] = useState(false);
  const [alignerNote, setAlignerNote] = useState('');
  const [alignerOpen, setAlignerOpen] = useState<null | { tid: string; mode: 'back' | 'concern' }>(null);
  const [changeRequest, setChangeRequest] = useState<{ appt: PortalAppt; type: 'reschedule' | 'cancel' } | null>(null);
  const [lang, setLang] = useState<keyof typeof copy>(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = window.localStorage.getItem('snapon_portal_lang');
    return (saved === 'hi' || saved === 'gu' || saved === 'en') ? saved : 'en';
  });
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [bookingSheet, setBookingSheet] = useState<{ token: string } | null>(null);
  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true);

  const t = copy[lang];

  useEffect(() => {
    try { window.localStorage.setItem('snapon_portal_lang', lang); } catch { /* ignore */ }
  }, [lang]);

  useEffect(() => {
    const handler = (event: Event) => { event.preventDefault(); setInstallPrompt(event); };
    window.addEventListener('beforeinstallprompt', handler as EventListener);
    return () => window.removeEventListener('beforeinstallprompt', handler as EventListener);
  }, []);

  // Cache verified PIN per token in sessionStorage so a refresh doesn't re-prompt.
  const pinKey = token ? `snapon_portal_pin_${token}` : '';
  const cachedPin = () => (pinKey && typeof window !== 'undefined') ? window.sessionStorage.getItem(pinKey) || '' : '';

  const callPortal = async (withPin: string | null) => {
    return await supabase.rpc('get_patient_portal', { _token: token ?? '', _pin: withPin ?? undefined });
  };

  const reloadPortal = async () => {
    if (!token) return;
    const { data: res } = await callPortal(cachedPin() || null);
    const obj = res as any;
    if (obj && !obj.error) setData(obj as PortalData);
    else if (obj?.error) {
      setData(null); setExtras(null); setSignedMedia({}); setBookingSheet(null);
      setError('This link is no longer available. Please check with your clinic.');
    }
  };

  // Consents + balance live behind their own per-link toggles, so they are
  // fetched separately and simply stay empty when the clinic keeps them off.
  const [extras, setExtras] = useState<PortalExtras | null>(null);
  useEffect(() => {
    if (!token || !data) return;
    (async () => {
      const { data: res } = await supabase.rpc('get_patient_portal_extras' as any, {
        _token: token, _pin: cachedPin() || undefined,
      });
      const obj = res as any;
      if (obj && !obj.error) setExtras(obj as PortalExtras);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, data?.patient?.id]);

  useEffect(() => {
    if (!photoFiles.length) { setPhotoPreviews([]); return; }
    const urls = photoFiles.map((f) => URL.createObjectURL(f));
    setPhotoPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [photoFiles]);

  useEffect(() => {
    if (!token) return;
    (async () => {
      const { data: res, error: rpcErr } = await callPortal(cachedPin() || null);
      if (rpcErr) { setError('Could not load your portal.'); setLoading(false); return; }
      const obj = res as any;
      if (obj?.error === 'pin_required' || obj?.error === 'bad_pin') {
        setPinRequired(true);
        if (obj.error === 'bad_pin') setPinError('Incorrect PIN. Try again.');
        try { window.sessionStorage.removeItem(pinKey); } catch { /* noop */ }
      } else if (obj?.error) {
        setError(obj.error === 'expired' ? 'This link has expired.' :
                 obj.error === 'revoked' ? 'This link has been deactivated by your clinic.' :
                 'Link not found. Please check with your clinic.');
      } else {
        setData(obj as PortalData);
      }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Live-sync: when staff confirm/decline a booking request or update an
  // appointment for this patient, re-fetch so the "Next appointment" tile
  // reflects reality without the patient pulling-to-refresh.
  useEffect(() => {
    const patientId = data?.patient?.id;
    if (!patientId) return;
    const ch = supabase
      .channel(`portal:${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `patient_id=eq.${patientId}` }, () => { reloadPortal(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointment_change_requests' }, () => { reloadPortal(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'aligner_progress_photos', filter: `patient_id=eq.${patientId}` }, () => { reloadPortal(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_companion_records', filter: `patient_id=eq.${patientId}` }, () => { reloadPortal(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plans', filter: `patient_id=eq.${patientId}` }, () => { reloadPortal(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plan_sections' }, () => { reloadPortal(); })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.patient?.id]);

  const submitPin = async () => {
    if (!pin.trim()) return;
    setPinSubmitting(true); setPinError(null);
    const { data: res, error: e } = await callPortal(pin.trim());
    setPinSubmitting(false);
    const obj = res as any;
    if (e) { setPinError('Could not verify PIN.'); return; }
    if (obj?.error === 'bad_pin' || obj?.error === 'pin_required') {
      setPinError('Incorrect PIN. Try again.');
      return;
    }
    if (obj?.error) { setError('Link unavailable.'); setPinRequired(false); return; }
    try { window.sessionStorage.setItem(pinKey, pin.trim()); } catch { /* noop */ }
    setData(obj as PortalData);
    setPinRequired(false);
    setPin('');
  };

  // Patient media lives in a private bucket. Ask the token-gated server
  // function to sign the stored paths so the companion view can show them.
  const [signedMedia, setSignedMedia] = useState<Record<string, string>>({});
  useEffect(() => {
    const raw = [
      ...((data?.aligner_photos || []).map((p) => p.url)),
      ...((data?.photos || []).map((p) => p.url)),
    ].filter(Boolean) as string[];
    if (!token || !raw.length) return;
    let alive = true;
    const sign = async () => {
      try {
        const res = await portalSignPaths({ data: { token, pin: cachedPin() || null, paths: raw.slice(0, 24) } });
        if (alive) setSignedMedia((prev) => ({ ...prev, ...(res?.urls || {}) }));
      } catch {
        if (alive) setSignedMedia((prev) => {
          const next = { ...prev };
          raw.forEach((path) => { delete next[path]; });
          return next;
        });
      }
    };
    void sign();
    const timer = setInterval(() => { void sign(); }, 12 * 60 * 1000);
    const onFocus = () => { void sign(); };
    window.addEventListener('focus', onFocus);
    return () => { alive = false; clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [token, data?.aligner_photos, data?.photos]);

  const submitAction = async (
    action_type: 'appointment_request' | 'message' | 'progress_photo'
      | 'aligner_change_confirmed' | 'aligner_backtrack' | 'aligner_concern',
    payload: Record<string, any>,
    successMsg = 'Sent to your clinic.',
  ) => {
    if (!token) return false;
    // (photo media is resolved to signed URLs below — the bucket is private)
    setSubmitting(true);
    const { data: res, error: e } = await supabase.rpc('submit_patient_portal_action', {
      _token: token, _action_type: action_type, _payload: { ...payload, _companion_pin: cachedPin() || null },
    });
    setSubmitting(false);
    const obj = res as any;
    if (e || obj?.error) {
      toast.error(obj?.error === 'no_active_treatment'
        ? 'No active aligner treatment on file.'
        : 'Could not submit. Please try again.');
      return false;
    }
    toast.success(successMsg);
    return true;
  };

  const uploadPhoto = async () => {
    if (!token || !data || !photoFiles.length) return;
    setSubmitting(true);
    try {
      for (const file of photoFiles) {
        // The bucket is private: post the bytes to the token-gated server
        // function, which stores them with the service role and hands back a
        // storage path. Readers resolve it to a signed URL.
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file'));
          reader.readAsDataURL(file);
        });
        const { path } = await portalPhotoUpload({
          data: {
            token,
            pin: cachedPin() || null,
            file_base64: base64,
            mime: file.type || 'image/jpeg',
            original_name: file.name,
          },
        });
        await submitAction('progress_photo', { photo_url: path, note: photoNote.trim(), original_name: file.name });
      }
      setPhotoFiles([]);
      setPhotoNote('');
      await reloadPortal();
    } catch (err: any) {
      toast.error(err?.message || 'Upload failed');
    } finally { setSubmitting(false); }
  };

  if (loading) {
    return <main className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main>;
  }
  if (pinRequired) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-background">
        <Card className="max-w-sm w-full p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">Enter your PIN</h1>
            <p className="text-xs text-muted-foreground mt-1">
              Your clinic protected this link with a private PIN. Ask them if you don't have it.
            </p>
          </div>
          <Input
            type="password"
            inputMode="numeric"
            autoFocus
            value={pin}
            onChange={(e) => { setPin(e.target.value); setPinError(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') submitPin(); }}
            placeholder="••••"
            className="text-center text-lg tracking-[0.5em] font-mono"
            maxLength={12}
          />
          {pinError && <p className="text-xs text-destructive">{pinError}</p>}
          <Button className="w-full" onClick={submitPin} disabled={pinSubmitting || !pin.trim()}>
            {pinSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Unlock'}
          </Button>
        </Card>
      </main>
    );
  }
  if (error || !data) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-background">
        <Card className="max-w-md w-full p-8 text-center space-y-3">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
          <h1 className="text-xl font-semibold">Unable to open portal</h1>
          <p className="text-muted-foreground text-sm">{friendlyError(error)}</p>
        </Card>
      </main>
    );
  }

  const next = data.next_appointment;
  const phase = data.current_phase;
  const aligners: AlignerInfo[] = (data.aligners && data.aligners.length > 0)
    ? data.aligners
    : (data.aligner ? [data.aligner] : []);
  const sections: CompanionSections = data.companion_sections || { messaging: true, photos: true, aligner: true, appointments: true, records: false };
  const allowDownload = data.branding?.allow_companion_download === true;
  // Prime the watermark cache from the payload so child <WatermarkedImage />
  // tiles render the correct text/position on first paint (no extra request).
  if (data.branding) primeBrandingCache(data.branding as any);
  const showAligner = sections.aligner !== false;
  const showAppointments = sections.appointments !== false;
  const showPhotos = sections.photos !== false;
  const showMessaging = sections.messaging !== false;
  const showRecords = sections.records === true;

  return (
    <main className="min-h-screen bg-background pt-safe pb-safe">
      <div className="max-w-lg mx-auto px-4 py-6 space-y-5">
        <header className="space-y-3">
          <div className="flex justify-between items-center gap-2">
            <SnaponLogo size={28} />
            <div className="flex items-center gap-1">
              {!isStandalone && installPrompt ? (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => installPrompt.prompt()}><Download className="h-4 w-4" />{t.install}</Button>
              ) : !isStandalone && isIOS ? (
                <Button asChild size="sm" variant="outline" className="gap-1"><a href="/install"><Download className="h-4 w-4" />{t.install}</a></Button>
              ) : null}
              <Button size="sm" variant="ghost" className="gap-1" onClick={() => setLang(lang === 'en' ? 'hi' : lang === 'hi' ? 'gu' : 'en')}><Languages className="h-4 w-4" />{lang.toUpperCase()}</Button>
            </div>
          </div>
          <div className="text-center">
            <p className="text-sm text-muted-foreground">{t.welcome}</p>
            <h1 className="text-2xl font-bold">{data.patient.name}</h1>
          </div>
        </header>

        {phase && (
          <Card className="p-5 bg-primary/5 border-primary/20">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{t.current}</p>
            <p className="text-lg font-semibold mt-1">{phase.name}</p>
            <p className="text-xs text-muted-foreground mt-1 capitalize">Status: {String(phase.status ?? '').replace(/_/g, ' ')}</p>
          </Card>
        )}

        {showAligner && aligners.length === 0 && (
          <Card className="p-5 border-dashed bg-muted/20">
            <div className="flex items-start gap-3">
              <TimerReset className="h-5 w-5 text-muted-foreground mt-0.5" />
              <div>
                <h2 className="font-semibold">Aligner tracking</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  No active aligner schedule has been started for this project yet. Once the clinic starts Upper or Lower aligner tracking, changes and the full schedule will appear here automatically.
                </p>
              </div>
            </div>
          </Card>
        )}

        {showAligner && aligners.length > 0 && aligners.map((al) => {
          const alDays = al.next_change_at ? differenceInCalendarDays(new Date(al.next_change_at), new Date()) : null;
          const isOpenBack = alignerOpen?.tid === al.id && alignerOpen?.mode === 'back';
          const isOpenConcern = alignerOpen?.tid === al.id && alignerOpen?.mode === 'concern';
          const isOpen = isOpenBack || isOpenConcern;
          const nextN = Math.min(al.next_pending_aligner_number ?? al.current_aligner_number + 1, al.total_aligners);
          const prevN = al.previous_aligner_number ?? Math.max(al.current_aligner_number - 1, 1);
          return (
            <Card key={al.id} className="p-5 bg-accent/50 border-primary/10 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground capitalize">{al.arch} arch · {t.aligner}</p>
                  <p className="text-xl font-bold mt-1">#{al.current_aligner_number} / {al.total_aligners}</p>
                  <p className="text-xs text-muted-foreground">{al.days_per_aligner} days/stage</p>
                  {al.last_change_at && (
                    <p className="text-[11px] text-muted-foreground mt-1">Last change: {format(new Date(al.last_change_at), 'dd MMM yyyy')}</p>
                  )}
                  {al.next_change_at && (
                    <p className="text-[11px] text-muted-foreground">Next due: {format(new Date(al.next_change_at), 'dd MMM yyyy')}</p>
                  )}
                </div>
                <div className="text-right">
                  <TimerReset className="h-5 w-5 text-primary ml-auto mb-1" />
                  <p className="text-sm font-semibold">{alDays === 0 ? t.dueToday : alDays && alDays < 0 ? `${Math.abs(alDays)} ${t.overdue}` : `${alDays ?? '—'} ${t.daysLeft}`}</p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex-1 text-center px-2 py-1.5 rounded-md bg-background/60 border">
                  <p className="text-muted-foreground">Previous</p>
                  <p className="font-semibold">#{prevN}</p>
                </div>
                <div className="flex-1 text-center px-2 py-1.5 rounded-md bg-primary text-primary-foreground">
                  <p className="opacity-80">Current</p>
                  <p className="font-semibold">#{al.current_aligner_number}</p>
                </div>
                <div className="flex-1 text-center px-2 py-1.5 rounded-md bg-background/60 border">
                  <p className="text-muted-foreground">Next</p>
                  <p className="font-semibold">#{nextN}</p>
                </div>
              </div>
              {/* Full schedule timeline */}
              {al.schedule && al.schedule.length > 0 && (
                <details open className="rounded-md border bg-background/40">
                  <summary className="cursor-pointer text-xs px-3 py-2 font-medium text-muted-foreground">
                    Full schedule ({al.schedule.length} stages)
                  </summary>
                  <ul className="px-3 pb-3 space-y-1 text-[11px] max-h-56 overflow-y-auto">
                    {al.schedule.map((s) => {
                      const isCurrent = s.aligner_number === al.current_aligner_number;
                      const confirmed = !!s.confirmed_at;
                      return (
                        <li key={s.aligner_number} className={`flex items-center justify-between gap-2 py-1 px-2 rounded ${isCurrent ? 'bg-primary/10 font-semibold' : ''}`}>
                          <span className="flex items-center gap-1.5">
                            {confirmed
                              ? <CheckCircle2 className="h-3 w-3 text-primary" />
                              : <span className="h-2 w-2 rounded-full bg-muted-foreground/40 inline-block" />}
                            <span>#{s.aligner_number}</span>
                          </span>
                          <span className="text-muted-foreground">
                            {confirmed
                              ? `Done ${format(new Date(s.confirmed_at!), 'dd MMM')}`
                              : `Due ${format(new Date(s.due_date), 'dd MMM yyyy')}`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
              {al.status === 'active' && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={submitting || al.current_aligner_number >= al.total_aligners}
                    onClick={async () => {
                      const ok = await submitAction('aligner_change_confirmed',
                        { treatment_id: al.id, arch: al.arch, confirmed_at: new Date().toISOString() },
                        `Switched to ${al.arch} #${nextN} — your clinic was notified.`);
                      if (ok) await reloadPortal();
                    }}>
                    <CheckCircle2 className="h-4 w-4 mr-1" />
                    I switched to #{nextN}
                  </Button>
                  {al.current_aligner_number > 1 && (
                    <Button size="sm" variant="outline" disabled={submitting}
                      onClick={() => setAlignerOpen(isOpenBack ? null : { tid: al.id, mode: 'back' })}>
                      Went back to #{prevN}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" disabled={submitting}
                    onClick={() => setAlignerOpen(isOpenConcern ? null : { tid: al.id, mode: 'concern' })}>
                    Report a problem
                  </Button>
                </div>
              )}
              {isOpen && (
                <div className="space-y-2">
                  <Textarea rows={2} placeholder={isOpenBack ? 'Why did you go back? (optional)' : 'Describe the problem (pain, fit, etc.)'}
                    value={alignerNote} onChange={e => setAlignerNote(e.target.value)} />
                  <div className="flex gap-2 justify-end">
                    <Button size="sm" variant="ghost" onClick={() => { setAlignerOpen(null); setAlignerNote(''); }}>Cancel</Button>
                    <Button size="sm" disabled={submitting || (isOpenConcern && !alignerNote.trim())}
                      onClick={async () => {
                        const ok = await submitAction(
                          isOpenBack ? 'aligner_backtrack' : 'aligner_concern',
                          { treatment_id: al.id, arch: al.arch, note: alignerNote.trim() },
                          isOpenBack ? 'Recorded — your clinic was notified.' : 'Sent to your clinic.',
                        );
                        if (ok) { setAlignerOpen(null); setAlignerNote(''); await reloadPortal(); }
                      }}>
                      {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send'}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          );
        })}

        {showAppointments && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2"><Calendar className="h-5 w-5 text-primary" /><h2 className="font-semibold">{t.appointment}</h2></div>
          {(data.upcoming_appointments && data.upcoming_appointments.length > 0) ? (
            <ul className="space-y-3">
              {data.upcoming_appointments.map((a) => (
                <li key={a.id} className="rounded-md border bg-background/60 p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{format(new Date(a.start_at), 'EEEE, dd MMM yyyy')}</p>
                      <p className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                        <Clock className="h-3 w-3" />{format(new Date(a.start_at), 'HH:mm')} · {a.kind}
                      </p>
                      {a.location && <p className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5"><MapPin className="h-3 w-3" />{a.location}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-[10px] uppercase tracking-wide rounded-full px-2 py-0.5 ${
                        a.status === 'confirmed' || a.status === 'checked_in' ? 'bg-success/10 text-success' :
                        a.status === 'pending_confirmation' || a.status === 'pending' ? 'bg-warning/10 text-warning' :
                        a.status === 'completed' ? 'bg-primary/10 text-primary' :
                        a.status === 'cancelled' || a.status === 'rejected' ? 'bg-destructive/10 text-destructive' :
                        'bg-muted text-muted-foreground'
                      }`}>
                        {a.status?.replace(/_/g,' ') || 'scheduled'}
                      </span>
                      {a.has_pending_change && (
                        <span className="text-[10px] uppercase tracking-wide rounded-full bg-warning/10 text-warning px-2 py-0.5">
                          Change pending
                        </span>
                      )}
                    </div>
                  </div>
                  {a.pending_change?.status === 'counter_proposed' && a.pending_change.counter_start && (
                    <div className="rounded-md border border-warning/30 bg-warning/10 p-2 space-y-2 text-xs">
                      <p>
                        Your clinic proposed a new time:{' '}
                        <strong>{format(new Date(a.pending_change.counter_start), 'EEE dd MMM, HH:mm')}</strong>
                      </p>
                      {a.pending_change.decision_note && (
                        <p className="italic text-muted-foreground">"{a.pending_change.decision_note}"</p>
                      )}
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="h-7 text-xs"
                          disabled={submitting}
                          onClick={async () => {
                            if (!token || !a.pending_change) return;
                            setSubmitting(true);
                            try {
                              await companionCounterRespond({
                                data: { token, pin: cachedPin() || null, request_id: a.pending_change.id, action: 'accept' },
                              });
                              toast.success('New time confirmed');
                              reloadPortal();
                            } catch (err: any) {
                              toast.error(err?.message || 'Could not accept');
                            } finally {
                              setSubmitting(false);
                            }
                          }}
                        >Accept new time</Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          disabled={submitting}
                          onClick={async () => {
                            if (!token || !a.pending_change) return;
                            setSubmitting(true);
                            try {
                              await companionCounterRespond({
                                data: { token, pin: cachedPin() || null, request_id: a.pending_change.id, action: 'decline' },
                              });
                              toast.success('Declined — your clinic has been notified');
                              reloadPortal();
                            } catch (err: any) {
                              toast.error(err?.message || 'Could not decline');
                            } finally {
                              setSubmitting(false);
                            }
                          }}
                        >Decline</Button>
                      </div>
                    </div>
                  )}
                  {!a.has_pending_change && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                        onClick={() => setChangeRequest({ appt: a, type: 'reschedule' })}>
                        <CalendarClock className="h-3 w-3" /> Reschedule
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 text-xs"
                        onClick={() => setChangeRequest({ appt: a, type: 'cancel' })}>
                        Cancel
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No upcoming appointment scheduled.</p>
          )}

          {apptSent ? (
            <p className="text-xs text-primary flex items-center gap-1"><CheckCircle2 className="h-3 w-3" /> Request sent — your clinic will confirm shortly.</p>
          ) : (
            <div className="space-y-2 pt-1 border-t pt-3">
              <p className="text-xs font-medium text-muted-foreground">{t.request}</p>
              {(data as any)?.allow_self_booking && (
                <>
                  <Button
                    variant="default"
                    size="sm"
                    disabled={submitting}
                    className="gap-1"
                    onClick={async () => {
                      if (!token) return;
                      setSubmitting(true);
                      try {
                        const res = await mintCompanionBookingLink({
                          data: { token, pin: cachedPin() || null },
                        });
                        if (!res?.token) {
                          toast.error('Could not open available slots. Please try again.');
                          return;
                        }
                        setBookingSheet({ token: res.token });
                      } catch (err: any) {
                        toast.error(
                          String(err?.message || '').includes('self_booking_disabled')
                            ? 'Self-booking is not enabled for this link.'
                            : 'Could not open available slots. Please try again.',
                        );
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                  >
                    <CalendarClock className="h-4 w-4" /> Book a slot
                  </Button>
                  <p className="text-[11px] text-muted-foreground">Pick from your clinic's available slots — instant.</p>
                </>
              )}
              <Button
                variant={(data as any)?.allow_self_booking ? 'outline' : 'default'}
                size="sm"
                disabled={submitting}
                className="gap-1"
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    const ok = await submitAction(
                      'appointment_request',
                      { requested_at: new Date().toISOString(), preferred_date: null, note: null },
                      'Request sent — your clinic will confirm shortly.',
                    );
                    if (ok) setApptSent(true);
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                <CalendarClock className="h-4 w-4" /> {t.request}
              </Button>
              <p className="text-[11px] text-muted-foreground">Your clinic will confirm a time and message you back.</p>
            </div>
          )}
        </Card>
        )}

        <RequestAppointmentChangeDialog
          open={!!changeRequest}
          onOpenChange={(v) => { if (!v) setChangeRequest(null); }}
          appointment={changeRequest ? {
            id: changeRequest.appt.id,
            appointment_date: changeRequest.appt.appointment_date,
            start_time: changeRequest.appt.start_time || '00:00',
            duration_minutes: changeRequest.appt.duration_minutes ?? undefined,
          } : null}
          requesterKind="patient_companion"
          companionToken={token}
          companionPin={cachedPin() || null}
          defaultType={changeRequest?.type || 'reschedule'}
          onSubmitted={() => { reloadPortal(); }}
        />

        {data.journey && data.journey.length > 0 && (
          <Card className="p-5">
            <h2 className="font-semibold mb-3">{t.journey}</h2>
            <ul className="space-y-2">
              {data.journey.slice(0, 5).map(j => (
                <li key={j.id} className="flex items-start gap-3 text-sm">
                  <span className="mt-1 inline-block h-2 w-2 rounded-full bg-primary shrink-0" />
                  <div>
                    <p className="font-medium capitalize">{j.kind.replace(/_/g, ' ')}</p>
                    {j.current_stage && <p className="text-muted-foreground text-xs capitalize">Stage: {j.current_stage.replace(/_/g, ' ')}</p>}
                    <p className="text-xs text-muted-foreground">Started {format(new Date(j.started_at), 'dd MMM yyyy')}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {showPhotos && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2"><ImagePlus className="h-5 w-5 text-primary" /><h2 className="font-semibold">{t.photo}</h2></div>
          {photoPreviews.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {photoPreviews.map((src, i) => (
                <div key={src} className="relative">
                  <img src={src} alt={`Progress preview ${i + 1}`} className="aspect-square w-full rounded-md object-cover border" />
                  <button
                    type="button"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => setPhotoFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute -top-1 -right-1 rounded-full bg-destructive px-1.5 text-xs leading-5 text-destructive-foreground"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" size="sm" className="gap-1.5" onClick={() => setBurstOpen(true)}>
              <Camera className="h-4 w-4" /> Burst camera
            </Button>
            <Button type="button" variant="outline" size="sm" className="gap-1.5" asChild>
              <label>
                <ImagePlus className="h-4 w-4" /> Add photos
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    const picked = Array.from(e.target.files || []);
                    e.currentTarget.value = '';
                    // Copy the bytes now: a phone can release a just-picked
                    // photo before the Upload button is pressed.
                    for (const f of picked) {
                      try {
                        const safe = await snapshotPickedFile(f);
                        setPhotoFiles((prev) => [...prev, safe]);
                      } catch (err) {
                        toast.error(friendlyUploadError(err, f.name));
                      }
                    }
                  }}
                />
              </label>
            </Button>
          </div>
          <Label className="block">
            <Input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.currentTarget.value = '';
                if (!f) return;
                try {
                  const safe = await snapshotPickedFile(f);
                  setPhotoFiles((prev) => [...prev, safe]);
                } catch (err) {
                  toast.error(friendlyUploadError(err, f.name));
                }
              }}
              className="text-sm"
            />
            <span className="mt-1 block text-[11px] text-muted-foreground">
              Single shot with your phone camera, or use Burst camera above for several photos in a row.
            </span>
          </Label>
          <Textarea placeholder={t.note} value={photoNote} onChange={e => setPhotoNote(e.target.value)} rows={2} />
          <Button className="w-full gap-2" disabled={!photoFiles.length || submitting} onClick={uploadPhoto}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            {t.upload}{photoFiles.length > 1 ? ` (${photoFiles.length})` : ''}
          </Button>
          {((data.aligner_photos?.length || 0) + (data.photos?.length || 0)) > 0 && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              {(data.aligner_photos || []).slice(0, 6).map((p) => (
                signedMedia[p.url]
                  ? <WatermarkedImage key={`ap-${p.id}`} src={signedMedia[p.url]} alt={`Aligner #${p.stage_no ?? '?'} ${p.arch ?? ''}`} allowDownload={allowDownload} className="aspect-square rounded-md object-cover border w-full" />
                  : <div key={`ap-${p.id}`} className="aspect-square rounded-md border bg-muted animate-pulse" aria-label="Loading photo" />
              ))}
              {(data.photos || []).slice(0, 6).map((p) => (
                signedMedia[p.url]
                  ? <WatermarkedImage key={`p-${p.id}`} src={signedMedia[p.url]} alt={p.note || 'Progress photo'} allowDownload={allowDownload} className="aspect-square rounded-md object-cover border w-full" />
                  : <div key={`p-${p.id}`} className="aspect-square rounded-md border bg-muted animate-pulse" aria-label="Loading photo" />
              ))}
            </div>
          )}
        </Card>
        )}

        {showRecords && (data.records?.length || 0) > 0 && (
          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /><h2 className="font-semibold">Shared records</h2></div>
            <ul className="space-y-2">
              {(data.records || []).map((r) => (
                <li key={r.id} className="space-y-2 rounded-md border bg-background/60 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{r.title}</p>
                    {r.description && <p className="text-xs text-muted-foreground line-clamp-2">{r.description}</p>}
                    {r.shared_at && <p className="text-[10px] text-muted-foreground mt-1">Shared {format(new Date(r.shared_at), 'dd MMM yyyy')}</p>}
                  </div>
                  {token && (
                    <CompanionRecordMedia
                      recordId={r.id}
                      token={token}
                      pin={cachedPin() || null}
                      kind={r.kind}
                      title={r.title}
                      allowDownload={allowDownload}
                    />
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}

        {/* Pending consents — only present when the clinic enabled this section. */}
        {(extras?.consents?.length || 0) > 0 && (
          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /><h2 className="font-semibold">Consents to sign</h2></div>
            <ul className="space-y-2">
              {(extras?.consents || []).map((c) => (
                <li key={c.id} className="rounded-md border bg-background/60 p-3 text-sm">
                  <p className="font-medium">{c.template_name}</p>
                  <p className="text-[11px] text-muted-foreground capitalize">
                    {c.status || 'pending'} · prepared {format(new Date(c.created_at), 'dd MMM yyyy')}
                  </p>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-muted-foreground">
              You sign these on the secure consent link your clinic sends, or in person at your visit.
            </p>
            <Button variant="outline" size="sm" className="w-full" disabled={submitting}
              onClick={() => submitAction('message', { text: 'Please send me the link to sign my pending consent forms.' })}>
              Ask for my signing link
            </Button>
          </Card>
        )}

        {/* Balance — read-only, no payment collection. */}
        {extras?.balance && (
          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /><h2 className="font-semibold">Balance</h2></div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {([
                ['Invoiced', extras.balance.invoiced],
                ['Paid', extras.balance.paid],
                ['Outstanding', extras.balance.outstanding],
              ] as Array<[string, number]>).map(([label, value]) => (
                <div key={label} className="rounded-md border bg-background/60 p-3">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
                  <p className="text-sm font-semibold mt-0.5">{Number(value || 0).toLocaleString()}</p>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Summary only — please pay at the clinic or through the details on your invoice.
            </p>
          </Card>
        )}

        {showMessaging && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2"><MessageSquare className="h-5 w-5 text-primary" /><h2 className="font-semibold">{t.message}</h2></div>
          <RichTextEditor value={message} onChange={setMessage} minHeight="80px" placeholder="Type your message..." compact />
          <Button className="w-full" disabled={!message.replace(/<[^>]*>/g, '').trim() || submitting}
            onClick={async () => { const ok = await submitAction('message', { text: message.trim() }); if (ok) setMessage(''); }}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : t.send}
          </Button>
        </Card>
        )}

        <p className="text-xs text-center text-muted-foreground flex items-center justify-center gap-1">
          <CheckCircle2 className="h-3 w-3" /> {t.secure}
        </p>
        <div className="pt-4 border-t flex flex-col items-center gap-1">
          <SnaponLogo size={20} />
          <p className="text-[10px] text-muted-foreground">© Snap-on Braces · portal.snaponbraces.com</p>
        </div>

        <Sheet open={!!bookingSheet} onOpenChange={(v) => { if (!v) setBookingSheet(null); }}>
          <SheetContent side="bottom" className="h-[92vh] sm:max-w-2xl sm:mx-auto sm:rounded-t-xl overflow-y-auto">
            <SheetHeader className="text-left">
              <SheetTitle className="flex items-center gap-2 text-base">
                <CalendarClock className="w-4 h-4" /> Book your slot
              </SheetTitle>
              <SheetDescription className="text-xs">
                Pick from available times. You can close this to return to your dashboard.
              </SheetDescription>
            </SheetHeader>
            {bookingSheet && (
              <div className="mt-4 pb-8">
                <BookingCalendarPanel
                  token={bookingSheet.token}
                  pin={cachedPin() || null}
                  prefill={{ name: data.patient.name }}
                  hideHeader
                  onClose={() => setBookingSheet(null)}
                />
              </div>
            )}
          </SheetContent>
        </Sheet>

        <BurstCameraDialog
          open={burstOpen}
          onOpenChange={setBurstOpen}
          onDone={(files) => setPhotoFiles((prev) => [...prev, ...files])}
        />
      </div>
    </main>
  );
}
