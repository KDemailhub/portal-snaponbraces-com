import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ImageOff } from 'lucide-react';

/** Compact product photo: one fixed-size thumbnail; tap opens all photos. */
export default function ProductGallery({ name, images, variants, compact = false }: {
  name: string; images?: string[] | null;
  variants: { id: string; name: string; images?: string[] | null }[];
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const photos = [...(images ?? []).map(src => ({ src, label: name })), ...variants.flatMap(v => (v.images ?? []).map(src => ({ src, label: v.name })))];
  const size = compact ? 'h-14 w-14' : 'h-24 w-full';
  if (!photos.length) {
    return <div className={`${size} shrink-0 rounded border bg-muted/40 grid place-items-center`} aria-hidden="true"><ImageOff className="h-4 w-4 text-muted-foreground" /></div>;
  }
  const current = photos[Math.min(index, photos.length - 1)];
  return <>
    <Button variant="ghost" className={`${size} relative shrink-0 border p-1`} aria-label={`View ${name} photos`} onClick={() => { setIndex(0); setOpen(true); }}>
      <img src={photos[0].src} alt={name} loading="lazy" className="h-full w-full object-contain" />
      {photos.length > 1 && <span className="absolute bottom-0.5 right-0.5 rounded bg-background/90 px-1 text-[10px] text-muted-foreground">+{photos.length - 1}</span>}
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>{current.label}</DialogTitle></DialogHeader>
        <img src={current.src} alt={current.label} className="max-h-[60vh] w-full object-contain" />
        {photos.length > 1 && <div className="flex gap-2 overflow-x-auto pb-1">
          {photos.map((p, i) => <Button key={`${p.src}-${i}`} variant={i === index ? 'secondary' : 'ghost'} className="h-14 w-14 shrink-0 border p-1" aria-label={`Photo ${i + 1}: ${p.label}`} onClick={() => setIndex(i)}>
            <img src={p.src} alt="" className="h-full w-full object-contain" />
          </Button>)}
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}
