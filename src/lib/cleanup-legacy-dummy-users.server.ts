import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const BodySchema = z.object({
  dry_run: z.boolean().optional().default(false),
});

export type CleanupLegacyDummyUsersInput = z.infer<typeof BodySchema>;

export function validateCleanupLegacyDummyUsers(data: unknown): CleanupLegacyDummyUsersInput {
  const parsed = BodySchema.safeParse(data ?? {});
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  return parsed.data;
}

export async function handleCleanupLegacyDummyUsers(data: CleanupLegacyDummyUsersInput, context: { userId: string }) {
  const callerId = context.userId;
  const { data: callerRole, error: roleLookupError } = await supabaseAdmin.from('user_roles')
    .select('role').eq('user_id', callerId).eq('role', 'admin').limit(1).maybeSingle();
  if (roleLookupError || callerRole?.role !== 'admin') throw new Error('Admin only');

  const dryRun = Boolean(data?.dry_run);
  const admin = supabaseAdmin;

  const { data: profileRows, error: findErr } = await admin
    .from('profiles')
    .select('user_id, email, display_name')
    .ilike('email', '%@dummy.local');
  if (findErr) throw new Error(findErr.message);

  // Login-only accounts have no profiles row, which is exactly why earlier
  // passes missed them. Enumerate auth users too and union by user id.
  const targets: Array<{ user_id: string; email: string | null; display_name: string | null; profile: boolean }> =
    (profileRows ?? []).map((r) => ({ ...r, profile: true }));
  const seen = new Set(targets.map((t) => t.user_id));
  for (let page = 1; page <= 20; page++) {
    const { data: authPage, error: authErr } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (authErr) throw new Error(authErr.message);
    const users = authPage?.users ?? [];
    for (const u of users) {
      if (!u.email?.toLowerCase().endsWith('@dummy.local')) continue;
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      targets.push({ user_id: u.id, email: u.email, display_name: null, profile: false });
    }
    if (users.length < 200) break;
  }

  if (!targets || targets.length === 0) {
    return { ok: true, dry_run: dryRun, processed: 0, users: [], message: 'No legacy @dummy.local accounts found.' };
  }

  const report: Array<Record<string, unknown>> = [];

  for (const t of targets) {
    const userId = t.user_id;
    const [inv, exp] = await Promise.all([
      // soft-delete-ok: cleanup snapshot must capture deleted rows too
      admin.from('invoices').select('*').eq('user_id', userId),
      admin.from('expenses').select('*').eq('user_id', userId),
    ]);
    const invoiceIds = (inv.data ?? []).map((r: any) => r.id);
    const rec = invoiceIds.length
      // soft-delete-ok: cleanup snapshot must capture deleted rows too
      ? await admin.from('receipts').select('*').in('invoice_id', invoiceIds)
      : { data: [] as any[] };
    // The snapshot is the only record after deletion: a swallowed read error
    // would archive an incomplete history.
    if (inv.error) throw new Error(`invoices snapshot (${t.email}): ${inv.error.message}`);
    if (exp.error) throw new Error(`expenses snapshot (${t.email}): ${exp.error.message}`);
    if ('error' in rec && rec.error) throw new Error(`receipts snapshot (${t.email}): ${(rec.error as { message: string }).message}`);
    const snapshot = {
      reason: 'legacy_dummy_cleanup',
      invoices: inv.data || [],
      receipts: rec.data || [],
      expenses: exp.data || [],
    };

    const entry = {
      user_id: userId,
      email: t.email,
      display_name: t.display_name,
      has_profile: t.profile,
      invoice_count: inv.data?.length ?? 0,
      receipt_count: rec.data?.length ?? 0,
      expense_count: exp.data?.length ?? 0,
    };

    if (!dryRun) {
      await admin.from('user_archives').insert({
        user_id: userId,
        email: t.email,
        display_name: t.display_name,
        role: 'legacy_dummy',
        snapshot,
        archived_by: callerId,
      });

      const { error: delErr } = await admin.auth.admin.deleteUser(userId);
      if (delErr) {
        report.push({ ...entry, status: 'delete_failed', error: delErr.message });
        continue;
      }
      report.push({ ...entry, status: 'deleted' });
    } else {
      report.push({ ...entry, status: 'would_archive_and_delete' });
    }
  }

  return {
    ok: true,
    dry_run: dryRun,
    processed: report.length,
    users: report,
  };
}
