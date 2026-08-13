import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import {
  validateBackupRestore,
  handleBackupRestore,
  validateRestoreTxn,
  handleRestoreTxn,
  handleBackupManifest,
} from '@/lib/backup-restore.server';

export const backupRestore = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateBackupRestore(d))
  .handler(({ data, context }) => handleBackupRestore(data, context));

/** Single-transaction restore. Pass dryRun=true first to see the diff. */
export const restoreTransactional = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateRestoreTxn(d))
  .handler(({ data, context }) => handleRestoreTxn(data, context));

/** Manifest for an export: timestamp, schema version, row counts and checksums. */
export const backupManifest = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleBackupManifest(null, context));
