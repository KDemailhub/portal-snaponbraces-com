/**
 * UserAssetPolicyDialog — per-user override editor for asset access policy.
 * Inserts/updates a row in `asset_access_policies` with scope='user'.
 * "Use role default" deletes the override so the user falls back to their role.
 */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { clearAssetPolicyCache } from '@/hooks/useAssetPolicy';
import { toast } from 'sonner';

interface Override {
  id?: string;
  view_own: boolean;
  view_others: boolean;
  download_own: boolean;
  download_others: boolean;
  force_watermark_on_download: boolean;
}

const DEFAULTS: Override = {
  view_own: true,
  view_others: true,
  download_own: true,
  download_others: false,
  force_watermark_on_download: true,
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  userName: string;
}

export default function UserAssetPolicyDialog({ open, onOpenChange, userId, userName }: Props) {
  const [row, setRow] = useState<Override>(DEFAULTS);
  const [hasOverride, setHasOverride] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from('asset_access_policies')
        .select('id, view_own, view_others, download_own, download_others, force_watermark_on_download')
        .eq('scope', 'user')
        .eq('scope_id', userId)
        .maybeSingle();
      if (data) { setRow(data as Override); setHasOverride(true); }
      else { setRow(DEFAULTS); setHasOverride(false); }
      setLoading(false);
    })();
  }, [open, userId]);

  const save = async () => {
    setSaving(true);
    try {
      if (hasOverride && row.id) {
        const { error } = await supabase.from('asset_access_policies').update({
          view_own: row.view_own, view_others: row.view_others,
          download_own: row.download_own, download_others: row.download_others,
          force_watermark_on_download: row.force_watermark_on_download,
        }).eq('id', row.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('asset_access_policies').insert({
          scope: 'user', scope_id: userId,
          view_own: row.view_own, view_others: row.view_others,
          download_own: row.download_own, download_others: row.download_others,
          force_watermark_on_download: row.force_watermark_on_download,
        } as any);
        if (error) throw error;
      }
      clearAssetPolicyCache();
      toast.success('Asset policy override saved');
      onOpenChange(false);
    } catch (e: any) { toast.error(e?.message || 'Save failed'); }
    setSaving(false);
  };

  const reset = async () => {
    setSaving(true);
    try {
      await supabase.from('asset_access_policies').delete().eq('scope', 'user').eq('scope_id', userId);
      clearAssetPolicyCache();
      toast.success('Override cleared — using role default');
      onOpenChange(false);
    } catch (e: any) { toast.error(e?.message || 'Reset failed'); }
    setSaving(false);
  };

  const toggle = (k: keyof Override) => setRow(prev => ({ ...prev, [k]: !prev[k as keyof Override] }));

  const TOGGLES: Array<{ k: keyof Override; label: string; hint: string }> = [
    { k: 'view_own', label: 'View own', hint: 'Files this user uploaded' },
    { k: 'view_others', label: 'View others', hint: 'Files uploaded by other users' },
    { k: 'download_own', label: 'Download own', hint: 'Files this user uploaded' },
    { k: 'download_others', label: 'Download others', hint: 'Files uploaded by other users' },
    { k: 'force_watermark_on_download', label: 'Force watermark on download', hint: 'Stamps a watermark on every download' },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Asset access — {userName}</DialogTitle>
          <DialogDescription>
            Override the role default for this user. Clear the override to fall back to the role policy.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="py-6 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-3 py-2">
            {TOGGLES.map(t => (
              <div key={t.k} className="flex items-center justify-between gap-3 border-b pb-2 last:border-0">
                <div className="space-y-0.5">
                  <Label className="text-sm">{t.label}</Label>
                  <p className="text-[11px] text-muted-foreground">{t.hint}</p>
                </div>
                <Switch checked={row[t.k] as boolean} onCheckedChange={() => toggle(t.k)} />
              </div>
            ))}
            {!hasOverride && (
              <p className="text-[11px] text-muted-foreground italic">No override yet — currently using role default.</p>
            )}
          </div>
        )}
        <DialogFooter className="gap-2">
          {hasOverride && (
            <Button variant="ghost" onClick={reset} disabled={saving}>Use role default</Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving || loading}>{saving ? 'Saving...' : 'Save override'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}