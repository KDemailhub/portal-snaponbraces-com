import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { validateBackupRestore, handleBackupRestore } from '@/lib/backup-restore.server';

export const backupRestore = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateBackupRestore(d))
  .handler(({ data, context }) => handleBackupRestore(data, context));
