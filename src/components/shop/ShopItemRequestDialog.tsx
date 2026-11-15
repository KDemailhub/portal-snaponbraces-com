/**
 * ShopItemRequestDialog — ask for one or more items that are not in the Shop.
 * Requests stay private to the asker and shop managers until approved.
 */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { submitShopItemRequest, uploadShopRequestImage, signShopRequestImages } from '@/lib/shop-item-request.functions';
import type { ProductCategory } from '@/services/storefront';

const CURRENCIES = ['USD', 'UGX', 'KES', 'TZS', 'INR', 'EUR', 'GBP'];
const MAX_BYTES = 5 * 1024 * 1024;
const OTHER = '__other';

interface Line {
  key: string;
  item_name: string;
  category_id: string;
  category_name: string;
  description: string;
  quantity: string;
  expected_price: string;
  currency: string;
  links: string;
  images: string[];
  uploading: boolean;
}

const blank = (): Line => ({
  key: crypto.randomUUID(), item_name: '', category_id: '', category_name: '', description: '',
  quantity: '1', expected_price: '', currency: 'USD', links: '', images: [], uploading: false,
});

function RequestImage({ path }: { path: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await signShopRequestImages({ data: { paths: [path] } });
        if (active) setUrl(res.urls[path] || '');
      } catch { if (active) setUrl(''); }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 50 * 60 * 1000);
    const onFocus = () => { void load(); };
    window.addEventListener('focus', onFocus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [path]);
  if (!url) return <span className="h-full w-full grid place-items-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></span>;
  return <img src={url} alt="Request preview" className="h-full w-full object-cover" />;
}

function toBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

export default function ShopItemRequestDialog({ open, onOpenChange, categories, onSent }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  categories: ProductCategory[];
  onSent?: () => void;
}) {
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const patch = (key: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const upload = async (key: string, files: FileList | null) => {
    if (!files?.length) return;
    patch(key, { uploading: true });
    const urls: string[] = [];
    for (const f of Array.from(files).slice(0, 8)) {
      if (!f.type.startsWith('image/')) { toast.error(`${f.name}: only photos can be added`); continue; }
      if (f.size > MAX_BYTES) { toast.error(`${f.name} is larger than 5 MB`); continue; }
      try {
        const res = await uploadShopRequestImage({ data: { name: f.name, type: f.type, base64: await toBase64(f) } });
        urls.push(res.path);
      } catch { toast.error(`Could not add ${f.name}`); }
    }
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, uploading: false, images: [...l.images, ...urls].slice(0, 8) } : l)));
  };

  const reset = () => { setLines([blank()]); setNote(''); };

  const send = async () => {
    const filled = lines.filter((l) => l.item_name.trim());
    if (filled.length === 0) { toast.error('Add the name of at least one item.'); return; }
    if (lines.some((l) => l.uploading)) { toast.error('Wait for the photos to finish uploading.'); return; }
    setSending(true);
    try {
      const res = await submitShopItemRequest({
        data: {
          note: note.trim() || null,
          items: filled.map((l) => ({
            item_name: l.item_name,
            category_id: l.category_id && l.category_id !== OTHER ? l.category_id : null,
            category_name: l.category_id === OTHER ? l.category_name : null,
            description: l.description,
            quantity: Number(l.quantity) || 1,
            expected_price: l.expected_price === '' ? null : Number(l.expected_price),
            currency: l.currency,
            reference_urls: l.links.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean),
            images: l.images,
          })),
        },
      });
      toast.success(`${res.count} item request${res.count === 1 ? '' : 's'} sent`, {
        description: 'We will review and let you know. You can follow it under My orders → Item requests.',
      });
      reset();
      onOpenChange(false);
      onSent?.();
    } catch (e) {
      const code = (e as Error)?.message;
      toast.error(code === 'forbidden' ? 'Your account is not set up to order from the Shop. Ask an administrator.' : 'Could not send your request. Please try again.');
    } finally { setSending(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!sending) onOpenChange(o); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Request items not in the Shop</DialogTitle>
          <DialogDescription>
            Tell us what you need. Only you and our team can see this request until it is approved and added to the Shop.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {lines.map((l, i) => (
            <Card key={l.key} className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Item {i + 1}</span>
                {lines.length > 1 && (
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Remove item"
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                )}
              </div>
              <div>
                <Label className="text-xs">Item name *</Label>
                <Input value={l.item_name} maxLength={200} onChange={(e) => patch(l.key, { item_name: e.target.value })} placeholder="e.g. Orthodontic pliers — Weingart" />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label className="text-xs">Category</Label>
                  <Select value={l.category_id || undefined} onValueChange={(v) => patch(l.key, { category_id: v })}>
                    <SelectTrigger><SelectValue placeholder="Choose (optional)" /></SelectTrigger>
                    <SelectContent>
                      {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                      <SelectItem value={OTHER}>Other / not listed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {l.category_id === OTHER && (
                  <div>
                    <Label className="text-xs">Suggested category</Label>
                    <Input value={l.category_name} maxLength={120} onChange={(e) => patch(l.key, { category_name: e.target.value })} />
                  </div>
                )}
              </div>
              <div>
                <Label className="text-xs">Details (size, brand, specification)</Label>
                <Textarea rows={2} value={l.description} maxLength={4000} onChange={(e) => patch(l.key, { description: e.target.value })} />
              </div>
              <div className="grid gap-2 grid-cols-3">
                <div>
                  <Label className="text-xs">Quantity</Label>
                  <Input type="number" min={1} max={9999} value={l.quantity} onChange={(e) => patch(l.key, { quantity: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Expected price (each)</Label>
                  <Input type="number" min={0} step="0.01" value={l.expected_price} onChange={(e) => patch(l.key, { expected_price: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Currency</Label>
                  <Select value={l.currency} onValueChange={(v) => patch(l.key, { currency: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="text-xs">Links (supplier page, catalogue) — one per line</Label>
                <Textarea rows={2} value={l.links} onChange={(e) => patch(l.key, { links: e.target.value })} placeholder="https://…" />
              </div>
              <div>
                <Label className="text-xs">Photos</Label>
                <div className="flex flex-wrap gap-2 mt-1">
                  {l.images.map((src) => (
                    <div key={src} className="relative h-14 w-14 rounded border overflow-hidden">
                      <RequestImage path={src} />
                      <button type="button" aria-label="Remove photo" className="absolute top-0 right-0 bg-background/80 rounded-bl p-0.5"
                        onClick={() => patch(l.key, { images: l.images.filter((x) => x !== src) })}>
                        <Trash2 className="h-3 w-3 text-destructive" />
                      </button>
                    </div>
                  ))}
                  {l.images.length < 8 && (
                    <label className="h-14 w-14 rounded border border-dashed flex items-center justify-center cursor-pointer hover:bg-accent/40" title="Add photos">
                      {l.uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4 text-muted-foreground" />}
                      <input type="file" accept="image/*" multiple className="hidden" disabled={l.uploading}
                        onChange={(e) => { void upload(l.key, e.target.files); e.target.value = ''; }} />
                    </label>
                  )}
                </div>
              </div>
            </Card>
          ))}
          {lines.length < 20 && (
            <Button variant="outline" size="sm" className="gap-1" onClick={() => setLines((ls) => [...ls, blank()])}>
              <Plus className="h-3.5 w-3.5" /> Add another item
            </Button>
          )}
          <div>
            <Label className="text-xs">Message for the team (optional)</Label>
            <Textarea rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>Cancel</Button>
          <Button onClick={send} disabled={sending} className="gap-1">
            {sending && <Loader2 className="h-4 w-4 animate-spin" />} Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
