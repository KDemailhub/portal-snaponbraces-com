/**
 * Right-side slide-over showing visual help guides filtered by user role +
 * current route's module tag. Triggered by the header `?` icon.
 */
import { useEffect, useMemo, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { BookOpen, Search } from 'lucide-react';
import { fetchVisualGuides, filterByRole, splitByModule, type VisualGuide } from '@/lib/visual-guides';
import { moduleTagForRoute, moduleTagLabel } from '@/lib/module-tags';
import { useAuthBootstrap } from '@/hooks/useAuthBootstrap';
import VisualGuideLightbox from './VisualGuideLightbox';
import { useAssetUrl } from '@/hooks/useAssetUrl';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentRoute: string;
}

function GuideThumb({ guide, onClick }: { guide: VisualGuide; onClick: () => void }) {
  const url = useAssetUrl(guide.image_path, 600);
  return (
    <button
      onClick={onClick}
      className="group text-left rounded-lg border border-border bg-card hover:border-primary/40 hover:shadow-md transition-all overflow-hidden"
    >
      <div className="aspect-[4/3] bg-muted relative overflow-hidden">
        {url ? (
          <img
            src={url}
            alt={guide.name}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">
            Loading…
          </div>
        )}
      </div>
      <div className="p-2.5 space-y-1">
        <p className="text-xs font-medium truncate">{guide.name}</p>
        <Badge variant="outline" className="text-[9px] px-1 py-0">
          {moduleTagLabel(guide.module_tag)}
        </Badge>
      </div>
    </button>
  );
}

export default function VisualGuidePane({ open, onOpenChange, currentRoute }: Props) {
  const [guides, setGuides] = useState<VisualGuide[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'here' | 'all'>('here');
  const [lightbox, setLightbox] = useState<VisualGuide | null>(null);
  const { role } = useAuthBootstrap();

  const moduleTag = useMemo(() => moduleTagForRoute(currentRoute), [currentRoute]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchVisualGuides()
      .then((rows) => setGuides(filterByRole(rows, role ?? null)))
      .finally(() => setLoading(false));
  }, [open, role]);

  const { here, elsewhere } = useMemo(() => splitByModule(guides, moduleTag), [guides, moduleTag]);

  const filterQ = (list: VisualGuide[]) => {
    if (!query.trim()) return list;
    const q = query.toLowerCase();
    return list.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.description ?? '').toLowerCase().includes(q) ||
        moduleTagLabel(g.module_tag).toLowerCase().includes(q),
    );
  };

  const visibleHere = filterQ(here);
  const visibleAll = filterQ(guides);
  const lightboxList = activeTab === 'here' ? visibleHere : visibleAll;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="w-full sm:max-w-lg p-0 flex flex-col">
          <SheetHeader className="p-4 pb-3 border-b border-border/50 shrink-0">
            <SheetTitle className="flex items-center gap-2 text-base">
              <BookOpen className="w-4 h-4 text-primary" /> Visual help guides
            </SheetTitle>
            <SheetDescription className="text-xs">
              Visual walkthroughs filtered to your role and current page.
            </SheetDescription>
            <div className="relative mt-1">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search guides…"
                className="h-8 pl-7 text-xs"
              />
            </div>
          </SheetHeader>

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'here' | 'all')} className="flex-1 flex flex-col min-h-0">
            <TabsList className="mx-4 mt-3 grid grid-cols-2 h-8 shrink-0">
              <TabsTrigger value="here" className="text-xs">
                This page ({visibleHere.length})
              </TabsTrigger>
              <TabsTrigger value="all" className="text-xs">
                All available ({visibleAll.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="here" className="flex-1 m-0 mt-3 min-h-0">
              <ScrollArea className="h-full px-4 pb-4">
                {loading ? (
                  <div className="text-xs text-muted-foreground text-center py-12">Loading guides…</div>
                ) : visibleHere.length === 0 ? (
                  <div className="text-xs text-muted-foreground text-center py-12">
                    No guides yet for <span className="font-medium">{moduleTagLabel(moduleTag)}</span>.
                    {elsewhere.length > 0 && ' Switch to "All available" to browse everything.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {visibleHere.map((g) => (
                      <GuideThumb key={g.id} guide={g} onClick={() => setLightbox(g)} />
                    ))}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>

            <TabsContent value="all" className="flex-1 m-0 mt-3 min-h-0">
              <ScrollArea className="h-full px-4 pb-4">
                {loading ? (
                  <div className="text-xs text-muted-foreground text-center py-12">Loading guides…</div>
                ) : visibleAll.length === 0 ? (
                  <div className="text-xs text-muted-foreground text-center py-12">
                    No visual guides have been published yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {visibleAll.map((g) => (
                      <GuideThumb key={g.id} guide={g} onClick={() => setLightbox(g)} />
                    ))}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </SheetContent>
      </Sheet>

      <VisualGuideLightbox
        open={!!lightbox}
        guide={lightbox}
        list={lightboxList}
        onClose={() => setLightbox(null)}
        onNavigate={setLightbox}
      />
    </>
  );
}
