/**
 * Interactive Help Manual.
 *
 * Lists topics from `manual_topics` filtered by the current user's role and
 * permissions. Supports a `?ctx=<route>` query param to bias the list to
 * topics tagged with that route hint (used by the contextual `?` button).
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowLeft, BookOpen, Search } from 'lucide-react';
import { useAuthBootstrap } from '@/hooks/useAuthBootstrap';
import { usePermissions } from '@/hooks/usePermissions';
import {
  fetchManualTopics,
  filterTopicsForUser,
  filterTopicsByRoute,
  renderMarkdown,
  type ManualTopic,
} from '@/lib/manual';
import { routeContextFor } from '@/lib/manual-routes';
import Header from '@/components/Header';

export default function Help() {
  const [topics, setTopics] = useState<ManualTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { role } = useAuthBootstrap();
  const { can } = usePermissions();

  const ctxRoute = params.get('ctx');
  const isAdmin = role === 'admin';

  useEffect(() => {
    fetchManualTopics().then(rows => {
      setTopics(rows);
      setLoading(false);
    });
  }, []);

  const visible = useMemo(() => {
    const filtered = filterTopicsForUser(topics, { role, can: can as never, isAdmin });
    if (ctxRoute) {
      const ctx = routeContextFor(ctxRoute);
      const scoped = filterTopicsByRoute(filtered, ctx.routes);
      // Keep contextual matches at the top, rest after
      const contextualSlugs = new Set(scoped.map(t => t.slug));
      return [...scoped, ...filtered.filter(t => !contextualSlugs.has(t.slug))];
    }
    return filtered;
  }, [topics, role, can, isAdmin, ctxRoute]);

  const searched = useMemo(() => {
    if (!query.trim()) return visible;
    const q = query.toLowerCase();
    return visible.filter(t =>
      t.title.toLowerCase().includes(q) || t.body_markdown.toLowerCase().includes(q)
    );
  }, [visible, query]);

  // Auto-select first topic when list changes
  useEffect(() => {
    if (!selected && searched.length > 0) setSelected(searched[0].slug);
    if (selected && !searched.find(t => t.slug === selected) && searched.length > 0) {
      setSelected(searched[0].slug);
    }
  }, [searched, selected]);

  const current = searched.find(t => t.slug === selected) || null;
  const ctx = ctxRoute ? routeContextFor(ctxRoute) : null;

  return (
    <div className="min-h-screen bg-background">
      <Header title="Help" />
      <div className="container mx-auto px-4 py-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-semibold">Help & guides</h1>
            {ctx && (
              <Badge variant="secondary" className="ml-2 text-xs">
                For: {ctxRoute}
              </Badge>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate(-1)} className="gap-1">
            <ArrowLeft className="w-4 h-4" /> Back
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4">
          <Card className="p-2 h-[calc(100vh-180px)] flex flex-col">
            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search topics…"
                className="h-8 pl-7 text-sm"
              />
            </div>
            <ScrollArea className="flex-1">
              <div className="space-y-0.5 pr-1">
                {loading ? (
                  <div className="text-xs text-muted-foreground px-2 py-4">Loading…</div>
                ) : searched.length === 0 ? (
                  <div className="text-xs text-muted-foreground px-2 py-4">
                    No topics match your role and permissions yet.
                  </div>
                ) : (
                  searched.map(t => (
                    <button
                      key={t.slug}
                      onClick={() => setSelected(t.slug)}
                      className={`w-full text-left text-sm px-2.5 py-2 rounded-md transition-colors ${
                        selected === t.slug
                          ? 'bg-primary/10 text-primary font-medium'
                          : 'hover:bg-muted text-foreground'
                      }`}
                    >
                      {t.title}
                    </button>
                  ))
                )}
              </div>
            </ScrollArea>
          </Card>

          <Card className="p-6 h-[calc(100vh-180px)] overflow-auto">
            {current ? (
              <article
                className="prose-sm max-w-none space-y-2 [&_p]:leading-relaxed [&_p]:text-sm [&_li]:text-sm"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(current.body_markdown) }}
              />
            ) : (
              <div className="text-sm text-muted-foreground">Pick a topic on the left to read it.</div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
