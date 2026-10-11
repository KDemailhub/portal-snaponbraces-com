import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
export default function ProductGallery({ name, images, variants }: {
  name: string; images?: string[] | null;
  variants: { id: string; name: string; images?: string[] | null }[];
}) {
  const [selected, setSelected] = useState<{ src: string; label: string } | null>(null);
  const photos = [...(images ?? []).map(src => ({ src, label: name })), ...variants.flatMap(v => (v.images ?? []).map(src => ({ src, label: v.name })))];
  if (!photos.length) return null;
  return <>
    <div className="flex gap-2 overflow-x-auto pb-1" aria-label={`${name} photos`}>
      {photos.map((photo, i) => <div key={`${photo.src}-${i}`} className="w-20 shrink-0">
        <Button variant="ghost" className="h-20 w-20 border p-1" aria-label={`View ${photo.label} photo ${i + 1}`} onClick={() => setSelected(photo)}>
          <img src={photo.src} alt={photo.label} loading="lazy" className="h-full w-full object-contain" />
        </Button>
        <p className="mt-1 text-xs text-muted-foreground break-words">{photo.label}</p>
      </div>)}
    </div>
    <Dialog open={!!selected} onOpenChange={open => { if (!open) setSelected(null); }}>
      <DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>{selected?.label}</DialogTitle></DialogHeader>
        {selected && <img src={selected.src} alt={selected.label} className="max-h-[65vh] w-full object-contain" />}
      </DialogContent>
    </Dialog>
  </>;
}
