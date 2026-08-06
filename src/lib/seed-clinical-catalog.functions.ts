import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { handleSeedClinicalCatalog } from '@/lib/seed-clinical-catalog.server';

export const seedClinicalCatalog = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleSeedClinicalCatalog(context));
