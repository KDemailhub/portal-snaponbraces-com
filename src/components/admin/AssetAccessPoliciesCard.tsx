/**
 * AssetAccessPoliciesCard — admin Settings card to edit asset access policies
 * per role. Per-user overrides live in the same `asset_access_policies` table
 * (scope='user') and will be edited from Team Management in a follow-up.
 *
 * Columns: View own / View others / Download own / Download others /
 * Force watermark on download.
 */
import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Loader2, Lock, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { clearAssetPolicyCache } from '@/hooks/useAssetPolicy';
import { toast } from 'sonner';

interface Row {
  id?: string;
  scope: 'role';
  scope_id: string;
  view_own: boolean;
  view_others: boolean;
  download_own: boolean;
  download_others: boolean;
  force_watermark_on_download: boolean;
}

const ROLE_ORDER = ['admin','doctor','coordinator','customer_agent','sales','accounts','production','designer','dispatch','receptionist','lab','clinic','user','patient'];

const COLS: Array<{ key: keyof Row; label: string; hint?: string }> = [
  { key: 'view_own', label: 'View own' },
  { key: 'view_others', label: 'View others' },
  { key: 'download_own', label: 'Download own' },
  { key: 'download_others', label: 'Download others' },
  { key: 'force_watermark_on_download', label: 'Force watermark', hint: 'Applies to every downloaded file' },
];

export default function AssetAccessPoliciesCard() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from('asset_access_policies')
        .select('id, scope, scope_id, view_own, view_others, download_own, download_others, force_watermark_on_download')
        .eq('scope', 'role');
      if (error) { toast.error(error.message); setLoading(false); return; }
      const byId = new Map<string, Row>();
      (data || []).forEach((r) => byId.set(r.scope_id, r as Row));
      const ordered = ROLE_ORDER.map((r) => byId.get(r)).filter(Boolean) as Row[];
      setRows(ordered);
      setLoading(false);
    })();
  }, []);

  const toggle = (idx: number, key: keyof Row) => {
    setRows((prev) => prev.map((r, i) => i === idx ? { ...r, [key]: !r[key as keyof Row] } : r));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      for (const r of rows) {
        const { error } = await supabase
          .from('asset_access_policies')
          .update({
            view_own: r.view_own,
            view_others: r.view_others,
            download_own: r.download_own,
            download_others: r.download_others,
            force_watermark_on_download: r.force_watermark_on_download,
          })
          .eq('id', r.id!);
        if (error) throw error;
      }
      clearAssetPolicyCache();
      toast.success('Asset policies saved');
      setDirty(false);
    } catch (e: any) {
      toast.error(e?.message || 'Save failed');
    }
    setSaving(false);
  };

  if (loading) return (
    <Card><CardContent className="py-6 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></CardContent></Card>
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Lock className="w-4 h-4" /> Asset access policies
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-xs text-muted-foreground leading-snug">
          Controls who can view and download project assets. Per-role defaults shown here; per-user overrides live in Team Management.
          Admin is always unrestricted regardless of these toggles.
        </p>
        <div className="overflow-x-auto rounded border">
          <table className="w-full text-xs">
            <thead className="bg-muted/40">
              <tr>
                <th className="text-left p-2 sticky left-0 bg-muted/40">Role</th>
                {COLS.map((c) => (
                  <th key={String(c.key)} className="text-center p-2 whitespace-nowrap" title={c.hint}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={r.scope_id} className="border-t">
                  <td className="p-2 font-medium capitalize sticky left-0 bg-background">{r.scope_id.replace('_', ' ')}</td>
                  {COLS.map((c) => (
                    <td key={String(c.key)} className="text-center p-2">
                      <Switch
                        checked={r[c.key] as boolean}
                        onCheckedChange={() => toggle(idx, c.key)}
                        disabled={r.scope_id === 'admin'}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end pt-2 border-t">
          <Button size="sm" onClick={save} disabled={saving || !dirty} className="gap-1">
            {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
