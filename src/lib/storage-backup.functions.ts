import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { handleStorageManifest } from '@/lib/storage-backup.server';

/** Admin-only. Returns metadata + signed URLs for every stored object. */
export const storageManifest = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleStorageManifest(null, context));