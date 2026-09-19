/**
 * FeatureFlagsCard — admin-only toggles for app_feature_flags rows.
 * Lists every flag, lets admins enable/disable in one click,
 * and busts the in-memory flag cache so the change applies immediately.
 */
import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Flag, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { refreshFlags } from '@/lib/feature-flags';
import { toast } from 'sonner';

interface FlagRow { name: string; enabled: boolean; description: string | null; }

export default function FeatureFlagsCard() {
  const [flags, setFlags] = useState<FlagRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<string | null>(null);

  const load = async () => {
    const { data, error } = await supabase
      .from('app_feature_flags')
      .select('name, enabled, description')
      .order('name')
      .limit(200);
    if (error) toast.error('Failed to load flags');
    setFlags((data ?? []) as FlagRow[]);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const toggle = async (row: FlagRow) => {
    setPending(row.name);
    const next = !row.enabled;
    const { error } = await supabase
      .from('app_feature_flags')
      .update({ enabled: next, updated_at: new Date().toISOString() })
      .eq('name', row.name);
    setPending(null);
    if (error) { toast.error(`Failed to update ${row.name}`); return; }
    refreshFlags();
    setFlags((prev) => prev.map((f) => f.name === row.name ? { ...f, enabled: next } : f));
    toast.success(`${row.name} ${next ? 'enabled' : 'disabled'}`);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Flag className="w-4 h-4" /> Feature flags
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {loading && <p className="text-xs text-muted-foreground">Loading…</p>}
        {!loading && flags.length === 0 && (
          <p className="text-xs text-muted-foreground">No feature flags defined yet.</p>
        )}
        {flags.map((f) => (
          <div key={f.name} className="flex items-start justify-between gap-3 border-b last:border-0 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium font-mono">{f.name}</p>
              {f.description && <p className="text-xs text-muted-foreground">{f.description}</p>}
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              {pending === f.name && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
              <Switch checked={f.enabled} onCheckedChange={() => toggle(f)} disabled={pending === f.name} />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
