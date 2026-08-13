import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Regression guard for the identity backbone.
 *
 * public.resolve_entity_id() once used min(se.id) on a uuid column. Postgres has
 * no min(uuid) aggregate, so every trigger that calls the resolver with a name
 * present failed at runtime — which broke writes to patients, case_requests,
 * appointments and user_assignments. Typechecks cannot see that, so we guard the
 * SQL statically here, and exercise the four real write paths from the database
 * side via public.identity_writes_selftest() (admin-only, self-rolling-back).
 */
const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations');

function allMigrationSql(): { file: string; sql: string }[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => ({ file: f, sql: readFileSync(join(MIGRATIONS_DIR, f), 'utf8') }));
}

/** min()/max() applied to something that looks like a uuid identifier column. */
const UUID_AGGREGATE = /\b(min|max)\s*\(\s*(?:[a-z_][a-z0-9_]*\.)?(id|_id|[a-z0-9_]*_id)\s*\)/gi;

describe('identity resolver SQL', () => {
  const migrations = allMigrationSql();

  it('has migrations to scan', () => {
    expect(migrations.length).toBeGreaterThan(0);
  });

  it('never aggregates a uuid id column with min()/max()', () => {
    const offenders: string[] = [];
    for (const { file, sql } of migrations) {
      for (const m of sql.matchAll(UUID_AGGREGATE)) {
        // count(*) is fine; only min/max over uuid ids are invalid in Postgres.
        offenders.push(`${file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('resolves via count(*) + ORDER BY ... LIMIT 1 in the newest resolver definition', () => {
    const withResolver = migrations
      .filter(({ sql }) => sql.includes('FUNCTION public.resolve_entity_id'))
      .sort((a, b) => a.file.localeCompare(b.file));
    expect(withResolver.length).toBeGreaterThan(0);
    const latest = withResolver[withResolver.length - 1].sql;
    const body = latest.slice(latest.indexOf('FUNCTION public.resolve_entity_id'));
    expect(body).toContain('count(*)');
    expect(body).toMatch(/ORDER BY\s+se\.id\s+LIMIT 1/i);
  });

  it('keeps a self-test that exercises all four identity-trigger tables', () => {
    const selftest = migrations.find(({ sql }) =>
      sql.includes('FUNCTION public.identity_writes_selftest'),
    );
    expect(selftest, 'identity_writes_selftest migration missing').toBeTruthy();
    for (const table of ['patients', 'case_requests', 'appointments', 'user_assignments']) {
      expect(selftest!.sql).toContain(`INSERT INTO public.${table}`);
    }
  });
});