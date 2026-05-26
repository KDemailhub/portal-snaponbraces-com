/**
 * ToolCategoryAccessCard — admin-only management of category-level tool grants.
 * Writes to public.tool_assignments (scope='role' | 'user', category_code=<cat>).
 * Used together with the existing per-tool visibility on `tools`. Resolution
 * happens in the can_use_tool() RPC: user/category > role/category > per-tool.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Plus, X, Layers } from 'lucide-react';
import { toast } from 'sonner';

const ROLES = ['admin','doctor','coordinator','customer_agent','sales','production','designer','dispatch','accounts','lab','clinic','user'];

type Assignment = {
  id: string;
  category_code: string | null;
  tool_code: string | null;
  scope: 'role' | 'user';
  scope_id: string;
};

export default function ToolCategoryAccessCard() {
  const [categories, setCategories] = useState<string[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [newCat, setNewCat] = useState('');

  const refresh = async () => {
    setLoading(true);
    const [t, a] = await Promise.all([
      supabase.from('tools').select('category').eq('is_deleted', false),
      supabase.from('tool_assignments').select('id, category_code, tool_code, scope, scope_id').not('category_code', 'is', null),
    ]);
    const cats = [...new Set(((t.data || []) as any[]).map(r => r.category || 'general'))].sort();
    setCategories(cats);
    setAssignments((a.data || []) as Assignment[]);
    setLoading(false);
  };

  useEffect(() => { refresh(); }, []);

  const grantsByCat = useMemo(() => {
    const map: Record<string, Assignment[]> = {};
    for (const a of assignments) {
      if (!a.category_code) continue;
      (map[a.category_code] = map[a.category_code] || []).push(a);
    }
    return map;
  }, [assignments]);

  const grant = async (cat: string, role: string) => {
    const exists = (grantsByCat[cat] || []).some(g => g.scope === 'role' && g.scope_id === role);
    if (exists) return;
    const { error } = await supabase.from('tool_assignments').insert({
      category_code: cat, scope: 'role', scope_id: role,
    } as any);
    if (error) return toast.error(error.message);
    toast.success(`Granted "${cat}" to ${role}`);
    refresh();
  };

  const revoke = async (id: string) => {
    const { error } = await supabase.from('tool_assignments').delete().eq('id', id);
    if (error) return toast.error(error.message);
    refresh();
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Layers className="w-4 h-4 text-primary" /> Tool Category Access
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Grant an entire category to a role. Overrides per-tool visibility for tools in that category.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Loading…</div>
        ) : categories.length === 0 ? (
          <div className="text-sm text-muted-foreground">No tool categories yet.</div>
        ) : (
          <div className="space-y-3">
            {categories.map(cat => {
              const grants = grantsByCat[cat] || [];
              return (
                <div key={cat} className="border rounded p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium capitalize">{cat}</span>
                    <span className="text-[10px] text-muted-foreground">{grants.length} grant(s)</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {grants.map(g => (
                      <Badge key={g.id} variant="secondary" className="gap-1">
                        {g.scope}:{g.scope_id}
                        <button onClick={() => revoke(g.id)} className="hover:text-destructive ml-0.5"><X className="w-3 h-3" /></button>
                      </Badge>
                    ))}
                    {grants.length === 0 && <span className="text-[11px] text-muted-foreground">No grants — falls back to per-tool visibility.</span>}
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1 border-t">
                    {ROLES.filter(r => !grants.some(g => g.scope === 'role' && g.scope_id === r)).map(r => (
                      <Badge key={r} variant="outline" className="cursor-pointer text-xs capitalize" onClick={() => grant(cat, r)}>
                        <Plus className="w-2.5 h-2.5 mr-0.5" />{r}
                      </Badge>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}