/**
 * ShareSettingsDialog — one panel for every public link on a project.
 *
 * Journey, Phase and Plan links are the same idea at different levels of the
 * hierarchy, so they are managed in one place instead of three dialogs:
 *  - Companion + Journey  → /p/<token> and /journey/<token> (one token on the project)
 *  - Phase                → /phase/<token>   (one token per phase)
 *  - Plan report          → /report/<token>  (one token per plan)
 *
 * Pick one row to see everything about it; tick several rows to apply the same
 * PIN, expiry, revoke, re-enable or regenerate to all of them in one action.
 * Each link keeps its own token, PIN and expiry — nothing is merged.
 */
import { useCallback, useEffect, useState } from 'react';
import { useCanManageCatalogue } from '@/hooks/useCanManageCatalogue';
import { Link as RouterLink } from '@/lib/router-compat';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, ShieldAlert, ShieldCheck, KeyRound, Trash2, Save, CalendarClock, Droplet, Settings as SettingsIcon, RefreshCcw, Eye, Copy, Link2, AlertTriangle, ShoppingCart } from 'lucide-react';
import ShareShopLinkDialog from '@/components/shop/ShareShopLinkDialog';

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
  /** The project the links belong to. Resolved from targetId when omitted. */
  patientId?: string;
  /** Which row should be selected when the panel opens. */
  targetId?: string;
  target?: ShareTarget;
  patientName?: string;
  /** Label of the entity the caller opened from, used only in the header copy. */
  entityLabel?: string;
}

interface LinkRow {
  key: string;
  kind: ShareTarget;
  id: string;
  label: string;
  sublabel: string;
  token: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  pin_set_at: string | null;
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

const tableFor = (kind: ShareTarget): 'patients' | 'phases' | 'treatment_plans' =>
  kind === 'patient' ? 'patients' : kind === 'phase' ? 'phases' : 'treatment_plans';

/** The real public address for a link — one place, so no button can build a dead one. */
export function publicPathForShare(kind: ShareTarget, token: string) {
  return kind === 'patient' ? `/p/${token}` : kind === 'phase' ? `/phase/${token}` : `/report/${token}`;
}

const ROW_COLS = 'share_token, share_token_revoked_at, share_token_expires_at, share_token_pin_set_at';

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
  /**
   * Layer 3: creating or changing share links is its own switch in the grid
   * (sharing.manage). Entry points are hidden when it is off; this is the
   * defence-in-depth check for anyone who reaches the dialog anyway.
   */
  const canManageShareLinks = isAdmin || can('sharing', 'manage');
  /** Price lists are commercial, so only storefront managers may share one. */
  const canShareShop = useCanManageCatalogue().allowed;
  const [shopLinkOpen, setShopLinkOpen] = useState(false);



  const [projectId, setProjectId] = useState<string | null>(patientId ?? null);
  const [rows, setRows] = useState<LinkRow[]>([]);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [activeKey, setActiveKey] = useState<string>('');
  const [ticked, setTicked] = useState<string[]>([]);

  const active = rows.find((r) => r.key === activeKey) || null;
  const activeKind: ShareTarget = active?.kind ?? target;
  const rowId = active?.id ?? (target === 'patient' ? patientId : targetId) ?? '';
  const isPatient = activeKind === 'patient';
  const tableName = tableFor(activeKind);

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

  /** Resolve the project when the panel was opened from a plan or a phase. */
  useEffect(() => {
    if (!open) return;
    if (patientId) { setProjectId(patientId); return; }
    if (!targetId) { setProjectId(null); return; }
    (async () => {
      if (target === 'phase') {
        const { data } = await supabase.from('phases').select('patient_id').eq('id', targetId).maybeSingle();
        setProjectId((data as any)?.patient_id ?? null);
      } else if (target === 'plan') {
        const { data } = await supabase.from('treatment_plans').select('phase_id').eq('id', targetId).maybeSingle();
        const phaseId = (data as any)?.phase_id;
        if (!phaseId) { setProjectId(null); return; }
        const { data: ph } = await supabase.from('phases').select('patient_id').eq('id', phaseId).maybeSingle();
        setProjectId((ph as any)?.patient_id ?? null);
      }
    })();
  }, [open, patientId, targetId, target]);

  /** Build the list of every link that exists on this project. */
  const loadRows = useCallback(async () => {
    if (!projectId) return;
    setRowsLoading(true);
    setRowsError(null);
    try {
      const [pat, phases] = await Promise.all([
        supabase.from('patients').select(`id, patient_name, ${ROW_COLS}`).eq('id', projectId).maybeSingle(),
        supabase.from('phases').select(`id, phase_name, created_at, ${ROW_COLS}`).eq('patient_id', projectId).order('created_at', { ascending: true }).limit(200),
      ]);
      if (pat.error) throw pat.error;
      if (phases.error) throw phases.error;
      const phaseRows = (phases.data as any[]) || [];
      let planRows: any[] = [];
      if (phaseRows.length) {
        const res0 = null;
        void res0;

        const res = await supabase
          .from('treatment_plans')
          .select(`id, plan_name, phase_id, created_at, ${ROW_COLS}`)
          .in('phase_id', phaseRows.map((p) => p.id))
          .order('created_at', { ascending: true })
          .limit(400);
        if (res.error) throw res.error;
        planRows = (res.data as any[]) || [];
      }

      const built: LinkRow[] = [];
      const p = pat.data as any;
      if (p) {
        built.push({
          key: `patient:${p.id}`, kind: 'patient', id: p.id,
          label: 'Companion + Journey',
          sublabel: 'One link, two views — /p/… and /journey/… share the same token',
          token: p.share_token ?? null, revoked_at: p.share_token_revoked_at ?? null,
          expires_at: p.share_token_expires_at ?? null, pin_set_at: p.share_token_pin_set_at ?? null,
        });
      }
      for (const ph of phaseRows) {
        built.push({
          key: `phase:${ph.id}`, kind: 'phase', id: ph.id,
          label: `Phase — ${ph.phase_name || 'Untitled phase'}`,
          sublabel: '/phase/… — this phase only',
          token: ph.share_token ?? null, revoked_at: ph.share_token_revoked_at ?? null,
          expires_at: ph.share_token_expires_at ?? null, pin_set_at: ph.share_token_pin_set_at ?? null,
        });
        for (const pl of planRows.filter((x) => x.phase_id === ph.id)) {
          built.push({
            key: `plan:${pl.id}`, kind: 'plan', id: pl.id,
            label: `Plan — ${pl.plan_name || 'Untitled plan'}`,
            sublabel: '/report/… — the plan report',
            token: pl.share_token ?? null, revoked_at: pl.share_token_revoked_at ?? null,
            expires_at: pl.share_token_expires_at ?? null, pin_set_at: pl.share_token_pin_set_at ?? null,
          });
        }
      }
      setRows(built);
      setActiveKey((prev) => {
        if (prev && built.some((r) => r.key === prev)) return prev;
        const wanted = target === 'patient' ? `patient:${projectId}` : `${target}:${targetId}`;
        return built.some((r) => r.key === wanted) ? wanted : (built[0]?.key ?? '');
      });
    } catch (e: any) {
      setRowsError(e?.message || 'Could not load the links for this project.');
    }
    setRowsLoading(false);
  }, [projectId, target, targetId]);

  useEffect(() => { if (open) loadRows(); }, [open, loadRows]);
  useEffect(() => { if (!open) { setTicked([]); setPin(''); setDays(''); setShowLog(false); } }, [open]);

  const loadActive = useCallback(async () => {
    if (!rowId) return;
    setLoading(true);
    const patientCols = `${ROW_COLS}, share_token_allow_self_booking, companion_sections`;
    const { data } = await supabase.from(tableName as any)
      .select(isPatient ? patientCols : ROW_COLS)
      .eq('id', rowId)
      .maybeSingle();
    setState({
      revoked_at: (data as any)?.share_token_revoked_at ?? null,
      expires_at: (data as any)?.share_token_expires_at ?? null,
      pin_set_at: (data as any)?.share_token_pin_set_at ?? null,
      allow_self_booking: isPatient ? !!(data as any)?.share_token_allow_self_booking : false,
      companion_sections: { ...DEFAULT_SECTIONS, ...((data as any)?.companion_sections || {}) },
    });
    setCurrentToken((data as any)?.share_token ?? null);
    setLoading(false);
    if (!isPatient) {
      const { data: g } = await supabase.from(tableName as any)
        .select('guest_remarks_enabled, guest_remark_cap').eq('id', rowId).maybeSingle();
      setGuestEnabled((g as any)?.guest_remarks_enabled === true);
      const cap = (g as any)?.guest_remark_cap;
      setGuestCap(cap === null || cap === undefined ? '' : String(cap));
    }
  }, [rowId, tableName, isPatient]);

  useEffect(() => { if (open && rowId) { setShowLog(false); setViews([]); loadActive(); } }, [open, rowId, loadActive]);

  useEffect(() => {
    if (!open || !isPatient) return;
    supabase.from('branding_settings')
      .select('watermark_text, watermark_position, watermark_opacity, allow_companion_download, logo_url')
      .eq('scope', 'global')
      .maybeSingle()
      .then(({ data }) => setBranding(data as any));
  }, [open, isPatient]);

  const refresh = async () => { await loadActive(); await loadRows(); };

  /** Rows an action applies to: every ticked row, or just the selected one. */
  const applyTargets = (): LinkRow[] => {
    const picked = rows.filter((r) => ticked.includes(r.key));
    if (picked.length) return picked;
    return active ? [active] : [];
  };

  /** Run one writer across every affected row and report per-row outcomes. */
  const runAcross = async (label: string, fn: (row: LinkRow) => Promise<void>) => {
    const targets = applyTargets();
    if (!targets.length) return;
    setBusy(true);
    const failed: string[] = [];
    for (const row of targets) {
      try { await fn(row); } catch (e: any) { failed.push(`${row.label}: ${e?.message || 'failed'}`); }
    }
    const ok = targets.length - failed.length;
    if (failed.length === 0) {
      toast.success(targets.length === 1 ? label : `${label} — ${ok} link${ok === 1 ? '' : 's'}`);
    } else if (ok === 0) {
      toast.error(`${label} failed. ${failed[0]}`);
    } else {
      toast.warning(`${label} on ${ok} of ${targets.length}. Not changed — ${failed.join('; ')}`);
    }
    await refresh();
    setBusy(false);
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

  const setPinOn = async (row: LinkRow, clear: boolean) => {
    if (row.kind === 'patient') {
      const { error } = await supabase.rpc('set_patient_portal_pin', {
        _patient_id: row.id,
        _pin: clear ? '' : pin.trim(),
      });
      if (error) throw error;
    } else {
      await setSharePin(row.kind as 'plan' | 'phase', row.id, clear ? null : pin.trim());
    }
  };

  const handleRevoke = () => runAcross('Link revoked', (r) => revokeShareToken(r.kind, r.id).then(() => undefined));
  const handleReenable = () => runAcross('Link re-enabled', (r) => setShareTokenExpiry(r.kind, r.id, days ? parseInt(days, 10) : null).then(() => undefined));
  const handleSaveExpiry = () => runAcross(days ? `Expires in ${days} day(s)` : 'Expiry cleared', (r) => setShareTokenExpiry(r.kind, r.id, days ? parseInt(days, 10) : null).then(() => undefined));
  const handleRegenerate = () => {
    const n = applyTargets().length;
    if (!confirm(`Regenerate ${n === 1 ? 'this share link' : `${n} share links`}? Anyone with the old link${n === 1 ? '' : 's'} will lose access immediately.`)) return;
    return runAcross('New share link issued — old link no longer works', (r) => regenerateShareToken(r.kind, r.id).then(() => undefined));
  };
  const handleSavePin = (clear = false) => runAcross(clear ? 'PIN cleared' : 'PIN set', async (r) => { await setPinOn(r, clear); }).then(() => setPin(''));

  const handleCopyLink = async (row: LinkRow) => {
    if (!row.token) { toast.error('This link has no token yet — regenerate it first.'); return; }
    const url = `${getPublicBaseUrl()}${publicPathForShare(row.kind, row.token)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied');
    } catch { toast.error('Copy failed'); }
  };

  const loadViews = async () => {
    if (!currentToken) { setViews([]); return; }
    setViewsLoading(true);
    try {
      const rowsOut = await fetchShareLinkViews(currentToken, 100);
      setViews(rowsOut);
    } catch (e: any) { toast.error(e?.message || 'Failed to load log'); }
    setViewsLoading(false);
  };

  const isRevoked = !!state.revoked_at;
  const isExpired = state.expires_at && new Date(state.expires_at) < new Date();
  const affected = applyTargets();
  const bulk = ticked.length > 0;

  const rowStatus = (r: LinkRow) => {
    if (r.revoked_at) return 'Revoked';
    if (r.expires_at && new Date(r.expires_at) < new Date()) return 'Expired';
    return 'Active';
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-3 border-b shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" /> Sharing &amp; links
          </DialogTitle>
          <DialogDescription className="text-xs">
            Every public link for {patientName || entityLabel || 'this project'} in one place. Journey, phase and plan links are the same thing at different levels — pick one, or tick several to change them together.
          </DialogDescription>
        </DialogHeader>

        {!canManageShareLinks ? (
          <div className="px-6 py-8 text-sm text-muted-foreground">
            Sharing links isn’t part of your role. Ask an administrator to turn on
            “Create and manage share links” for your role if you need it.
          </div>
        ) : (
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {/* The links on this project */}
          <div className="space-y-2 border rounded-md p-3 mb-4">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs flex items-center gap-1"><Link2 className="w-3 h-3" /> Links on this project</Label>
              {ticked.length > 0 && (
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => setTicked([])}>
                  Clear {ticked.length} ticked
                </Button>
              )}
            </div>
            {rowsLoading ? (
              <div className="py-4 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
            ) : rowsError ? (
              <div className="space-y-2 py-2">
                <p className="text-[11px] text-destructive flex items-start gap-1">
                  <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" /> {rowsError}
                </p>
                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={loadRows}>Try again</Button>
              </div>
            ) : rows.length === 0 ? (
              <p className="text-[11px] text-muted-foreground italic py-2">No links on this project yet.</p>
            ) : (
              <div className="space-y-1">
                {rows.map((r) => {
                  const isActive = r.key === activeKey;
                  const status = rowStatus(r);
                  return (
                    <div key={r.key} className={`flex items-start gap-2 rounded-md border p-2 ${isActive ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted/50'}`}>
                      <Checkbox
                        className="mt-0.5"
                        checked={ticked.includes(r.key)}
                        onCheckedChange={(v) => setTicked((t) => (v ? [...t, r.key] : t.filter((k) => k !== r.key)))}
                        aria-label={`Include ${r.label}`}
                      />
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setActiveKey(r.key)}>
                        <div className="text-xs font-medium truncate">{r.label}</div>
                        <div className="text-[10px] text-muted-foreground truncate">{r.sublabel}</div>
                        <div className="flex flex-wrap gap-1 pt-1">
                          <Badge variant={status === 'Active' ? 'default' : 'destructive'} className="text-[9px]">{status}</Badge>
                          {r.pin_set_at && <Badge variant="outline" className="text-[9px] gap-1"><KeyRound className="w-2.5 h-2.5" /> PIN</Badge>}
                          <Badge variant="outline" className="text-[9px]">
                            {r.expires_at ? `Expires ${formatProjectDate(r.expires_at)}` : 'Never expires'}
                          </Badge>
                        </div>
                      </button>
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px] gap-1" onClick={() => handleCopyLink(r)}>
                        <Copy className="w-3 h-3" /> Copy
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground leading-snug">
              Each link keeps its own token, PIN and expiry — revoking a phase link never touches the plan or companion link. Companion and Journey are one row because they genuinely share one token.
            </p>
          </div>

          {bulk && (
            <div className="mb-4 rounded-md border border-primary/40 bg-primary/5 p-3 text-[11px]">
              Changes below apply to the <strong>{affected.length}</strong> ticked link{affected.length === 1 ? '' : 's'}. Untick to go back to just the selected one.
            </div>
          )}

        {loading || !active ? (
          <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-5">
            {!bulk && (
              <div className="text-xs font-medium">{active.label}</div>
            )}
            {/* Status of the selected link */}
            {!bulk && (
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
                    const d = Math.ceil((new Date(state.expires_at).getTime() - Date.now()) / 86400000);
                    return d >= 0 ? ` (in ${d}d)` : ` (${Math.abs(d)}d ago)`;
                  })()}
                </Badge>
              )}
              {state.pin_set_at && (
                <Badge variant="outline" className="gap-1"><KeyRound className="w-3 h-3" /> PIN required</Badge>
              )}
            </div>
            )}

            {/* Revoke / re-enable */}
            <div className="space-y-2 border rounded-md p-3">
              <p className="text-xs font-medium">Access</p>
              <div className="grid grid-cols-2 gap-2">
                {!bulk && isRevoked ? (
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
                {bulk && (
                  <Button size="sm" variant="outline" onClick={handleReenable} disabled={busy} className="col-span-2">
                    Re-enable
                  </Button>
                )}
              </div>
              {!bulk && active.token && (
                <Button size="sm" variant="ghost" onClick={() => handleCopyLink(active)} className="w-full h-7 text-[11px] gap-1">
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
                {(bulk || state.expires_at) && (
                  <Button variant="ghost" size="sm" className="h-6 text-[10px] px-2 text-muted-foreground"
                    onClick={async () => { setDays(''); await handleSaveExpiry(); }}>
                    Clear expiry
                  </Button>
                )}
              </div>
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
              {(bulk || state.pin_set_at) && (
                <Button size="sm" variant="ghost" onClick={() => handleSavePin(true)} disabled={busy}
                  className="h-7 text-[11px] text-destructive hover:text-destructive">
                  Clear PIN
                </Button>
              )}
              <p className="text-[10px] text-muted-foreground">
                When set, the link prompts for this PIN before showing any data. Share it separately (SMS, in person). Each link holds its own PIN, even when you set the same one on several at once.
              </p>
            </div>

            {/* Remarks from link holders — the link that was opened governs:
                a plan link reads the plan's setting, a phase link its own. */}
            {!bulk && !isPatient && (
              <div className="space-y-2 border rounded-md p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <Label className="text-xs">Remarks from link holders</Label>
                    <p className="text-[11px] text-muted-foreground">
                      Off by default. When on, anyone with this {activeKind === 'phase' ? 'phase' : 'plan'} link (and the PIN, if set) can leave a remark with their name and contact details.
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

            {!bulk && isPatient && (
              <div className="space-y-1 border rounded-md p-3">
                <Label className="text-xs">Remarks from link holders</Label>
                <p className="text-[11px] text-muted-foreground">
                  The companion mini-app does not collect guest remarks — the patient replies through <strong>Messaging</strong> inside it. Remarks are set per plan or phase link, so pick one of those rows above.
                </p>
              </div>
            )}

            {/* Access log */}
            {!bulk && (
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
            )}

            {/* Companion-only controls below */}
            {!bulk && isPatient && (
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

        {/* Shop price-list link — a public link like the rest, so it is reachable
            from the same panel. It is not tied to this project: it opens the
            price list for one named recipient. */}
        {canShareShop && (
          <div className="px-4 pb-4">
            <div className="rounded-md border border-border p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <ShoppingCart className="w-3.5 h-3.5" /> Shop price list
              </div>
              <p className="text-[10px] text-muted-foreground leading-snug">
                Sends one named person a price list they can browse and order from. Always time-limited, capped, and PIN-protected if you set one. Not specific to this project.
              </p>
              <Button size="sm" variant="outline" className="w-full h-7 text-[11px] gap-1" onClick={() => setShopLinkOpen(true)}>
                <Link2 className="w-3 h-3" /> Create a shop price-list link
              </Button>
            </div>
          </div>
        )}
        </div>
        )}

        <ShareShopLinkDialog open={shopLinkOpen} onOpenChange={setShopLinkOpen} />

      </DialogContent>
    </Dialog>
  );
}
