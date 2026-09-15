/**
 * Tools — user-facing list of assigned tools (RLS does the filtering).
 */
import { useEffect } from 'react';
import { Link } from '@/lib/router-compat';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Wrench, FileText, Image as ImageIcon, AppWindow, ArrowRight } from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';
import { useRole } from '@/hooks/useRole';
import NoAccessScreen from '@/components/NoAccessScreen';

interface Tool {
  id: string; slug: string; title: string; description: string | null;
  kind: 'document'|'image'|'app'; icon: string|null; category: string|null;
}

const kindIcon = (k: Tool['kind']) =>
  k === 'document' ? FileText : k === 'image' ? ImageIcon : AppWindow;

export default function Tools() {
  // Layer 3: "Tools access" is a switch in the Roles & Permissions grid
  // (tools.view). RLS still limits which tools are assigned to the user.
  const { can, loading: permsLoading } = usePermissions();
  const { isAdmin } = useRole();
  const mayUseTools = isAdmin || can('tools', 'view');
  const { data: tools = [], isLoading } = useQuery({
    enabled: mayUseTools,
    queryKey: ['tools', 'mine'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tools')
        .select('id, slug, title, description, kind, icon, category')
        .eq('is_active', true).eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as Tool[];
    },
  });

  const grouped = tools.reduce<Record<string, Tool[]>>((acc, t) => {
    const k = t.category || 'general';
    (acc[k] = acc[k] || []).push(t);
    return acc;
  }, {});

  if (!permsLoading && !mayUseTools) {
    return <NoAccessScreen area="Tools" requirement="needs the Tools access switch turned on for your role" />;
  }

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><Wrench className="w-6 h-6 text-primary" />Tools</h1>
        <p className="text-sm text-muted-foreground">Utilities and references curated for you.</p>
      </div>
      {isLoading ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : tools.length === 0 ? (
        <Card><CardContent className="p-10 text-center text-muted-foreground">No tools assigned to you yet.</CardContent></Card>
      ) : (
        Object.entries(grouped).map(([cat, list]) => (
          <div key={cat} className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{cat}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {list.map(t => {
                const Icon = kindIcon(t.kind);
                return (
                  <Card key={t.id} className="hover:shadow-md transition-shadow">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Icon className="w-4 h-4 text-primary shrink-0" />
                          <CardTitle className="text-base truncate">{t.title}</CardTitle>
                        </div>
                        <Badge variant="outline" className="capitalize text-xs shrink-0">{t.kind}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {t.description && <p className="text-sm text-muted-foreground line-clamp-2">{t.description}</p>}
                      <Link to={`/tools/${t.slug}`}>
                        <Button size="sm" className="w-full">Open <ArrowRight className="w-3.5 h-3.5 ml-1" /></Button>
                      </Link>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
