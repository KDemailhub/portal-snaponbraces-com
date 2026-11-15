/**
 * DownloadAllButton — zips every attachment of a case request client-side and
 * saves it as one file. Signed URLs are resolved per file so private storage
 * objects download correctly.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { getAssetUrl } from '@/lib/asset-url';
import { format } from 'date-fns';

interface FileLike { url: string; name: string; type?: string }

export default function DownloadAllButton({
  files,
  zipName = 'attachments',
}: {
  files: FileLike[];
  zipName?: string;
}) {
  const [busy, setBusy] = useState(false);

  if (files.length === 0) return null;

  const run = async () => {
    setBusy(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const taken = new Set<string>();
      let added = 0;
      let skipped = 0;
      for (const f of files) {
        try {
          const url = await getAssetUrl(f.url);
          if (!url) { skipped += 1; continue; }
          const res = await fetch(url);
          if (!res.ok) { skipped += 1; continue; }
          const blob = await res.blob();
          let name = f.name || `file-${added + 1}`;
          let i = 1;
          while (taken.has(name)) {
            const dot = name.lastIndexOf('.');
            const base = dot > 0 ? name.slice(0, dot) : name;
            const ext = dot > 0 ? name.slice(dot) : '';
            name = `${base}-${++i}${ext}`;
          }
          taken.add(name);
          zip.file(name, blob);
          added += 1;
        } catch {
          skipped += 1;
        }
      }
      if (added === 0) { toast.error('Nothing could be downloaded'); return; }
      const out = await zip.generateAsync({ type: 'blob' });
      const href = URL.createObjectURL(out);
      const link = document.createElement('a');
      link.href = href;
      link.download = `${zipName.replace(/[^a-zA-Z0-9-_]+/g, '-')}-${format(new Date(), 'yyyyMMdd-HHmm')}.zip`;
      link.click();
      URL.revokeObjectURL(href);
      toast.success(`Downloaded ${added} file${added === 1 ? '' : 's'}${skipped ? ` · ${skipped} skipped` : ''}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={run}>
      {busy ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Download className="w-3 h-3 mr-1" />}
      Download all ({files.length})
    </Button>
  );
}
