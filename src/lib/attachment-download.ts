/**
 * Open / download a stored attachment. Stored references are private storage
 * paths, so they must be signed first; a raw path resolves against the site
 * and the browser reports "File wasn't available on site".
 */
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { extractAssetRef, getAssetUrl } from '@/lib/asset-url';

export async function openAttachment(ref: string) {
  // Open the tab synchronously so the popup blocker allows it.
  const w = window.open('', '_blank');
  const url = await getAssetUrl(ref);
  if (!url) { w?.close(); toast.error('This file could not be opened. You may not have access to it.'); return; }
  if (w) w.location.href = url; else window.location.href = url;
}

export async function downloadAttachment(ref: string, filename: string) {
  const asset = extractAssetRef(ref);
  let url: string | null = null;
  if (asset) {
    const { data } = await supabase.storage.from(asset.bucket).createSignedUrl(asset.path, 300, { download: filename || true });
    url = data?.signedUrl ?? null;
  } else {
    url = await getAssetUrl(ref);
  }
  if (!url) { toast.error('This file could not be downloaded. You may not have access to it.'); return; }
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
