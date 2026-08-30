/**
 * ShareSettingsDialog — manage the patient companion share token.
 * - Revoke / re-enable the public link
 * - Set / clear an expiry (days from now)
 * - Set / clear an optional 4–12 char PIN that the public portal asks for
 *
 * Used from PatientDetail's Share menu.
 */
import { useEffect, useState } from 'react';
import { Link as RouterLink } from '@/lib/router-compat';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Loader2, ShieldAlert, ShieldCheck, KeyRound, Trash2, Save, CalendarClock, Droplet, Settings as SettingsIcon, RefreshCcw, Eye, Copy } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { revokeShareToken, setShareTokenExpiry, regenerateShareToken, fetchShareLinkViews, setSharePin, type ShareViewRow, type ShareTarget } from '@/lib/share-tokens';
import { getPublicBaseUrl } from '@/lib/share-utils';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';
import { usePermissions } from '@/hooks/usePermissions';
import { formatProjectDate, formatProjectDateTime } from '@/lib/format';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Backwards-compatible: when target is 'patient' (default), pass patientId. */
  patientId?: string;
  /** For phase / plan share links, pass the entity id here and set target accordingly. */
  targetId?: string;
  target?: ShareTarget;
  patientName?: string;
  /** Label for the entity being shared, used in dialog copy (e.g. "Phase 2", "Plan A"). */
  entityLabel?: string;
}

interface State {
  revoked_at: string | null;
  expires_at: string | null;
  pin_set_at: string | null;
  allow_self_booking: boolean;
  companion_sections: Record<string, boolean>;
}

const DEFAULT_SECTIONS: Record<string, boolean> = {
  messaging: true, photos: true, aligner: true, appointments: true, records: false, plans: true,
  // Sensitive extras stay OFF unless staff deliberately switch them on.
  consents: false, balance: false,
};

const SECTION_LABELS: Array<{ key: string; label: string; desc: string }> = [
  { key: 'plans', label: 'Treatment plans', desc: 'Plan timeline, phases, attached media' },
  { key: 'messaging', label: 'Messaging', desc: 'Two-way chat with the clinic' },
  { key: 'photos', label: 'Photos & journey', desc: 'Progress photos and milestones' },
  { key: 'aligner', label: 'Aligner tracking', desc: 'Stage status, upcoming changes' },
  { key: 'appointments', label: 'Appointments', desc: 'Upcoming and past visits' },
  { key: 'records', label: 'Shared records', desc: 'Documents staff explicitly share' },
  { key: 'consents', label: 'Pending consents', desc: 'Consent forms awaiting the patient’s signature (off by default)' },
  { key: 'balance', label: 'Balance summary', desc: 'Invoiced / paid / outstanding totals, read-only (off by default)' },
];


export default function ShareSettingsDialog({ open, onOpenChange, patientId, targetId, target = 'patient', patientName, entityLabel }: Props) {
  const { isAdmin } = useRole();
  const { isAnyOrgLead } = useOrgRole();
  const { can } = usePermissions();
  /**
   * Who may open remarks to people without an account. This collects names,
   * contact details and IP, so it stays with platform admins, organisation
   * owners/admins, and anyone holding clinical edit rights.
   */
  const canManageRemarks = isAdmin || isAnyOrgLead || can('clinical', 'edit');
  const rowId = (target === 'patient' ? patientId : targetId) || patientId || targetId || '';
  const tableName: 'patients' | 'phases' | 'treatment_plans' =
    target === 'patient' ? 'patients' : target === 'phase' ? 'phases' : 'treatment_plans';
  const isPatient = target === 'patient';
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<State>({ revoked_at: null, expires_at: null, pin_set_at: null, allow_self_booking: false, companion_sections: DEFAULT_SECTIONS });
  const [currentToken, setCurrentToken] = useState<string | null>(null);
  const [days, setDays] = useState<string>('');
  const [pin, setPin] = useState('');
  const [branding, setBranding] = useState<{ watermark_text: string; watermark_position: string; watermark_opacity: number; allow_companion_download: boolean; logo_url: string | null } | null>(null);
  const [views, setViews] = useState<ShareViewRow[]>([]);
  const [viewsLoading, setViewsLoading] = useState(false);
  const [showLog, setShowLog] = useState(false);
  /** Guest remarks (plan and phase links): whether link holders may post, and the cap. */
  const [guestEnabled, setGuestEnabled] = useState(false);
  const [guestCap, setGuestCap] = useState<string>('3');

  useEffect(() => {
    if (!open || !rowId) return;
    setLoading(true);
    const patientCols = 'share_token, share_token_revoked_at, share_token_expires_at, share_token_pin_set_at, share_token_allow_self_booking, companion_sections';
    const nonPatientCols = 'share_token, share_token_revoked_at, share_token_expires_at, share_token_pin_set_at';
    supabase.from(tableName as any)
      .select(isPatient ? patientCols : nonPatientCols)
      .eq('id', rowId)
      .maybeSingle()
      .then(({ data }) => {
        setState({
          revoked_at: (data as any)?.share_token_revoked_at ?? null,
          expires_at: (data as any)?.share_token_expires_at ?? null,
          pin_set_at: (data as any)?.share_token_pin_set_at ?? null,
          allow_self_booking: isPatient ? !!(data as any)?.share_token_allow_self_booking : false,
          companion_sections: { ...DEFAULT_SECTIONS, ...((data as any)?.companion_sections || {}) },
        });
        setCurrentToken((data as any)?.share_token ?? null);
        setLoading(false);
      });
    if (!isPatient) {
      supabase.from(tableName as any)
        .select('guest_remarks_enabled, guest_remark_cap')
        .eq('id', rowId)
        .maybeSingle()
        .then(({ data }) => {
          setGuestEnabled((data as any)?.guest_remarks_enabled === true);
          const cap = (data as any)?.guest_remark_cap;
          setGuestCap(cap === null || cap === undefined ? '' : String(cap));
        });
    }
    if (isPatient) {
      supabase.from('branding_settings')
        .select('watermark_text, watermark_position, watermark_opacity, allow_companion_download, logo_url')
        .eq('scope', 'global')
        .maybeSingle()
        .then(({ data }) => setBranding(data as any));
    }
  }, [open, rowId, tableName, isPatient]);

  const refresh = async () => {
    const patientCols = 'share_token, share_token_revoked_at, share_token_expires_at, share_token_pin_set_at, share_token_allow_self_booking, companion_sections';
    const nonPatientCols = 'share_token, share_token_revoked_at, share_token_expires_at, share_token_pin_set_at';
    const { data } = await supabase.from(tableName as any)
      .select(isPatient ? patientCols : nonPatientCols)
      .eq('id', rowId).maybeSingle();
    setState({
      revoked_at: (data as any)?.share_token_revoked_at ?? null,
      expires_at: (data as any)?.share_token_expires_at ?? null,
      pin_set_at: (data as any)?.share_token_pin_set_at ?? null,
      allow_self_booking: isPatient ? !!(data as any)?.share_token_allow_self_booking : false,
      companion_sections: { ...DEFAULT_SECTIONS, ...((data as any)?.companion_sections || {}) },
    });
    setCurrentToken((data as any)?.share_token ?? null);
  };

  const toggleSection = async (key: string, next: boolean) => {
    if (!isPatient) return;
    const updated = { ...state.companion_sections, [key]: next };
    setState((s) => ({ ...s, companion_sections: updated }));
    const { error } = await supabase.from('patients')
      .update({ companion_sections: updated } as any).eq('id', rowId);
    if (error) toast.error(error.message);
  };

  const toggleSelfBooking = async (next: boolean) => {
    if (!isPatient) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('patients')
        .update({ share_token_allow_self_booking: next } as any)
        .eq('id', rowId);
      if (error) throw error;
      toast.success(next ? 'Self-booking enabled' : 'Self-booking disabled');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  /** Persist the guest-remark switch / cap. Empty cap means unlimited. */
  const saveGuestRemarks = async (next: { enabled?: boolean; cap?: string }) => {
    const enabled = next.enabled ?? guestEnabled;
    const capRaw = next.cap ?? guestCap;
    const cap = capRaw.trim() === '' ? null : Math.max(0, parseInt(capRaw, 10) || 0);
    setBusy(true);
    try {
      const { error } = await supabase.from(tableName as any)
        .update({ guest_remarks_enabled: enabled, guest_remark_cap: cap } as any)
        .eq('id', rowId);
      if (error) throw error;
      setGuestEnabled(enabled);
      setGuestCap(cap === null ? '' : String(cap));
      toast.success('Remark settings saved');
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const handleRevoke = async () => {
    setBusy(true);
    try {
      await revokeShareToken(target, rowId);
      toast.success('Link revoked');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const handleReenable = async () => {
    setBusy(true);
    try {
      await setShareTokenExpiry(target, rowId, days ? parseInt(days, 10) : null);
      toast.success('Link re-enabled');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const handleSaveExpiry = async () => {
    setBusy(true);
    try {
      await setShareTokenExpiry(target, rowId, days ? parseInt(days, 10) : null);
      toast.success(days ? `Link expires in ${days} day(s)` : 'Expiry cleared');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const handleRegenerate = async () => {
    if (!confirm('Regenerate this share link? Anyone with the old link will lose access immediately.')) return;
    setBusy(true);
    try {
      await regenerateShareToken(target, rowId);
      toast.success('New share link issued — old link no longer works');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const handleCopyLink = async () => {
    if (!currentToken) return;
    const origin = getPublicBaseUrl();
    const path =
      target === 'patient' ? `/p/${currentToken}` :
      target === 'phase' ? `/journey/${currentToken}` :
      `/report/${currentToken}`;
    const url = `${origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied');
    } catch { toast.error('Copy failed'); }
  };

  const loadViews = async () => {
    if (!currentToken) { setViews([]); return; }
    setViewsLoading(true);
    try {
      const rows = await fetchShareLinkViews(currentToken, 100);
      setViews(rows);
    } catch (e: any) { toast.error(e?.message || 'Failed to load log'); }
    setViewsLoading(false);
  };

  const handleSavePin = async (clear = false) => {
    setBusy(true);
    try {
      if (isPatient) {
        const { error } = await supabase.rpc('set_patient_portal_pin', {
          _patient_id: rowId,
          _pin: clear ? '' : pin.trim(),
        });
        if (error) throw error;
      } else {
        await setSharePin(target as 'plan' | 'phase', rowId, clear ? null : pin.trim());
      }
      toast.success(clear ? 'PIN cleared' : 'PIN set');
      setPin('');
      await refresh();
    } catch (e: any) { toast.error(e?.message || 'Failed'); }
    setBusy(false);
  };

  const isRevoked = !!state.revoked_at;
  const isExpired = state.expires_at && new Date(state.expires_at) < new Date();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-3 border-b shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" /> {isPatient ? 'Companion link settings' : `${target === 'phase' ? 'Phase' : 'Plan'} share link settings`}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isPatient
              ? `Control public access for ${patientName || 'this project'}'s companion mini-app.`
              : `Control public access for ${entityLabel || patientName || 'this shared view'}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
        {loading ? (
          <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-5">
            {/* Status */}
            <div className="flex flex-wrap gap-2 text-xs">
              {isRevoked ? (
                <Badge variant="destructive" className="gap-1"><ShieldAlert className="w-3 h-3" /> Revoked</Badge>
              ) : isExpired ? (
                <Badge variant="destructive" className="gap-1"><ShieldAlert className="w-3 h-3" /> Expired</Badge>
              ) : (
                <Badge variant="default" className="gap-1"><ShieldCheck className="w-3 h-3" /> Active</Badge>
              )}
              {state.expires_at && !isRevoked && (
                <Badge variant="outline" title={formatProjectDateTime(state.expires_at)}>
                  Expires {formatProjectDate(state.expires_at)}
                  {(() => {
                    const days = Math.ceil((new Date(state.expires_at).getTime() - Date.now()) / 86400000);
                    return days >= 0 ? ` (in ${days}d)` : ` (${Math.abs(days)}d ago)`;
                  })()}
                </Badge>
              )}
              {state.pin_set_at && (
                <Badge variant="outline" className="gap-1"><KeyRound className="w-3 h-3" /> PIN required</Badge>
              )}
            </div>

            {/* Revoke / re-enable */}
            <div className="space-y-2 border rounded-md p-3">
              <p className="text-xs font-medium">Access</p>
              <div className="grid grid-cols-2 gap-2">
                {isRevoked ? (
                  <Button size="sm" onClick={handleReenable} disabled={busy} className="col-span-2">
                    Re-enable link
                  </Button>
                ) : (
                  <Button size="sm" variant="destructive" onClick={handleRevoke} disabled={busy} className="gap-1">
                    <Trash2 className="w-3 h-3" /> Revoke
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={handleRegenerate} disabled={busy} className="gap-1">
                  <RefreshCcw className="w-3 h-3" /> Regenerate
                </Button>
              </div>
              {currentToken && (
                <Button size="sm" variant="ghost" onClick={handleCopyLink} className="w-full h-7 text-[11px] gap-1">
                  <Copy className="w-3 h-3" /> Copy current link
                </Button>
              )}
              <p className="text-[10px] text-muted-foreground leading-snug">
                Regenerate replaces the token — old links stop working immediately. Revoke keeps the token but blocks all access until re-enabled.
              </p>
            </div>

            {/* Expiry */}
            <div className="space-y-2 border rounded-md p-3">
              <Label className="text-xs">Expires in (days)</Label>
              <div className="flex gap-2">
                <Input type="number" min={1} max={3650} placeholder="leave blank = never"
                  value={days} onChange={e => setDays(e.target.value)} className="h-8 text-xs" />
                <Button size="sm" onClick={handleSaveExpiry} disabled={busy} className="gap-1">
                  <Save className="w-3 h-3" /> Save
                </Button>
              </div>
              <div className="flex gap-1 flex-wrap items-center">
                {[1, 7, 30, 90, 180].map(d => (
                  <Button key={d} variant="outline" size="sm" className="h-6 text-[10px] px-2"
                    onClick={() => setDays(String(d))}>{d}d</Button>
                ))}
                {state.expires_at && (
                  <Button variant="ghost" size="sm" className="h-6 text-[10px] px-2 text-muted-foreground"
                    onClick={async () => { setDays(''); await handleSaveExpiry(); }}>
                    Clear expiry
                  </Button>
                )}
              </div>
            </div>

            {/* Remarks from link holders — the link that was opened governs:
                a plan link reads the plan's setting, a phase link its own. */}
            {!isPatient && (
              <div className="space-y-2 border rounded-md p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <Label className="text-xs">Remarks from link holders</Label>
                    <p className="text-[11px] text-muted-foreground">
                      Off by default. When on, anyone with this {target === 'phase' ? 'phase' : 'plan'} link (and the PIN, if set) can leave a remark with their name and contact details.
                    </p>
                  </div>
                  <Switch checked={guestEnabled} disabled={busy || !canManageRemarks} onCheckedChange={(v) => saveGuestRemarks({ enabled: v })} />
                </div>
                {guestEnabled && (
                  <div className="flex items-end gap-2 pt-1">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Max remarks per link (blank = unlimited)</Label>
                      <Input value={guestCap} onChange={(e) => setGuestCap(e.target.value.replace(/[^0-9]/g, ''))} placeholder="3" className="h-8 w-24 text-xs" disabled={!canManageRemarks} />
                    </div>
                    <Button size="sm" variant="outline" className="h-8 text-[11px]" disabled={busy || !canManageRemarks} onClick={() => saveGuestRemarks({ cap: guestCap })}>
                      <Save className="w-3 h-3 mr-1" /> Save
                    </Button>
                  </div>
                )}
                <p className="text-[10px] text-muted-foreground">
                  {canManageRemarks
                    ? "Staff can delete a guest remark from the plan's Remarks tab. The cap counts remarks per link, not per person."
                    : 'Only an administrator or organisation owner can change this.'}
                </p>
              </div>
            )}

            {isPatient && (
              <div className="space-y-1 border rounded-md p-3">
                <Label className="text-xs">Remarks from link holders</Label>
                <p className="text-[11px] text-muted-foreground">
                  The companion mini-app does not collect guest remarks — the patient replies through <strong>Messaging</strong> above. Remarks are set per plan or phase share link.
                </p>
              </div>
            )}

            {/* Access log */}
            <div className="space-y-2 border rounded-md p-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs flex items-center gap-1"><Eye className="w-3 h-3" /> Access log</Label>
                <Button size="sm" variant="ghost" className="h-6 text-[11px]" onClick={() => { const next = !showLog; setShowLog(next); if (next) loadViews(); }}>
                  {showLog ? 'Hide' : 'Show'}
                </Button>
              </div>
              {showLog && (
                <div className="max-h-48 overflow-y-auto text-[11px] space-y-1">
                  {viewsLoading ? (
                    <div className="py-2 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
                  ) : views.length === 0 ? (
                    <p className="text-muted-foreground italic py-2">No recorded views yet.</p>
                  ) : (
                    views.map(v => (
                      <div key={v.id} className="flex items-center justify-between gap-2 border-b border-border/50 py-1 last:border-0">
                        <span title={formatProjectDateTime(v.viewed_at)}>{formatProjectDateTime(v.viewed_at)}</span>
                        <span className="text-muted-foreground truncate max-w-[160px]" title={v.user_agent || ''}>
                          {v.user_agent?.split(' ')[0] || '—'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
              <p className="text-[10px] text-muted-foreground leading-snug">
                Latest 100 recorded views. IP addresses are stored hashed for privacy.
              </p>
            </div>

            {/* PIN — available for companion, plan and phase links alike */}
            <div className="space-y-2 border rounded-md p-3">
              <Label className="text-xs flex items-center gap-1"><KeyRound className="w-3 h-3" /> PIN protection (4–12 chars)</Label>
              <div className="flex gap-2">
                <Input type="text" maxLength={12} placeholder={state.pin_set_at ? '•••• (replace)' : 'Set new PIN'}
                  value={pin} onChange={e => setPin(e.target.value)} className="h-8 text-xs font-mono" />
                <Button size="sm" onClick={() => handleSavePin(false)} disabled={busy || pin.trim().length < 4}>
                  Set
                </Button>
              </div>
              {state.pin_set_at && (
                <Button size="sm" variant="ghost" onClick={() => handleSavePin(true)} disabled={busy}
                  className="h-7 text-[11px] text-destructive hover:text-destructive">
                  Clear PIN
                </Button>
              )}
              <p className="text-[10px] text-muted-foreground">
                {isPatient
                  ? 'When set, the companion mini-app prompts for this PIN before showing any data. Share it with the patient through a separate channel (SMS, in person).'
                  : 'When set, this shared view prompts for the PIN before showing any plan data or media. Share it separately (SMS, in person).'}
              </p>
            </div>

            {/* Patient-only controls below */}
            {isPatient && (
            <>
            {/* Self-booking toggle */}
            <div className="space-y-2 border rounded-md p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Label className="text-xs flex items-center gap-1">
                    <CalendarClock className="w-3 h-3" /> Allow patient to self-book
                  </Label>
                  <p className="text-[10px] text-muted-foreground mt-1 leading-snug">
                    When on, the companion link shows a "Book a slot" button that opens the doctor's available calendar. When off, it only shows "Request appointment" (staff approve).
                  </p>
                </div>
                <Switch
                  checked={state.allow_self_booking}
                  disabled={busy}
                  onCheckedChange={toggleSelfBooking}
                />
              </div>
            </div>

            {/* Companion mini-portal section toggles */}
            <div className="space-y-2 border rounded-md p-3">
              <Label className="text-xs">Companion sections</Label>
              <p className="text-[10px] text-muted-foreground leading-snug">
                Control which tabs appear in the companion mini-app for this project.
              </p>
              <div className="space-y-2 pt-1">
                {SECTION_LABELS.map((s) => (
                  <div key={s.key} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium">{s.label}</div>
                      <div className="text-[10px] text-muted-foreground leading-snug">{s.desc}</div>
                    </div>
                    <Switch
                      checked={state.companion_sections[s.key] ?? false}
                      onCheckedChange={(v) => toggleSection(s.key, v)}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Branding & downloads (global, read-only here — admins can edit in Settings) */}
            <div className="space-y-2 border rounded-md p-3 bg-muted/30">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs flex items-center gap-1">
                  <Droplet className="w-3 h-3" /> Branding & downloads
                </Label>
                <Badge variant="outline" className="text-[9px] uppercase">Global</Badge>
              </div>
              <div className="text-[11px] space-y-1 text-muted-foreground">
                <div>
                  Watermark:{' '}
                  {branding?.watermark_text ? (
                    <span className="text-foreground font-medium">
                      "{branding.watermark_text}" · {branding.watermark_position} · {Math.round((branding.watermark_opacity ?? 0) * 100)}%
                    </span>
                  ) : (
                    <span className="text-foreground font-medium">Not set</span>
                  )}
                </div>
                <div>
                  Downloads:{' '}
                  <span className={`font-medium ${branding?.allow_companion_download ? 'text-foreground' : 'text-destructive'}`}>
                    {branding?.allow_companion_download ? 'Allowed' : 'Blocked'}
                  </span>
                </div>
              </div>
              {isAdmin ? (
                <Button asChild size="sm" variant="outline" className="w-full h-7 text-[11px] gap-1">
                  <RouterLink to="/settings#branding" onClick={() => onOpenChange(false)}>
                    <SettingsIcon className="w-3 h-3" /> Edit in Settings → Branding
                  </RouterLink>
                </Button>
              ) : (
                <p className="text-[10px] text-muted-foreground italic">Ask an admin to change these.</p>
              )}
              <p className="text-[10px] text-muted-foreground leading-snug">
                Applies to all share links (companion, journey, phase, plan, report). Not per-link.
              </p>
            </div>
            </>
            )}
          </div>
        )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
