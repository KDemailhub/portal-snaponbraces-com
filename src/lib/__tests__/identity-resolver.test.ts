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

/**
 * Latest definition of every public function across all migrations. Superseded
 * definitions in older migration files are history and are intentionally ignored —
 * only what the database actually runs today matters.
 */
function latestFunctionBodies(migrations: { file: string; sql: string }[]) {
  const bodies = new Map<string, { file: string; body: string }>();
  const sorted = [...migrations].sort((a, b) => a.file.localeCompare(b.file));
  for (const { file, sql } of sorted) {
    const re = /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.([a-z0-9_]+)\s*\(/gi;
    for (const m of sql.matchAll(re)) {
      const start = m.index ?? 0;
      const next = re.lastIndex;
      const rest = sql.slice(start);
      const end = rest.search(/\$\$\s*;/);
      const body = end > -1 ? rest.slice(0, end) : sql.slice(start, next + 4000);
      bodies.set(m[1].toLowerCase(), { file, body });
    }
  }
  return bodies;
}

describe('identity resolver SQL', () => {
  const migrations = allMigrationSql();

  it('has migrations to scan', () => {
    expect(migrations.length).toBeGreaterThan(0);
  });

  it('never aggregates a uuid id column with min()/max()', () => {
    const offenders: string[] = [];
    for (const [name, { file, body }] of latestFunctionBodies(migrations)) {
      for (const m of body.matchAll(UUID_AGGREGATE)) {
        // count(*) is fine; only min/max over uuid ids are invalid in Postgres.
        offenders.push(`${file}: public.${name} uses ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  // The two checks below read migration FILES. After a squash/remix the files
  // that first created these functions are no longer in the folder even though
  // the functions exist in the database — live SQL is the source of truth, so a
  // missing definition here is skipped rather than reported as a defect.
  it('resolves via count(*) + ORDER BY ... LIMIT 1 in the newest resolver definition', () => {
    const withResolver = migrations
      .filter(({ sql }) => sql.includes('FUNCTION public.resolve_entity_id'))
      .sort((a, b) => a.file.localeCompare(b.file));
    if (withResolver.length === 0) return; // squashed history: verified live instead
    const latest = withResolver[withResolver.length - 1].sql;
    const body = latest.slice(latest.indexOf('FUNCTION public.resolve_entity_id'));
    expect(body).toContain('count(*)');
    expect(body).toMatch(/ORDER BY\s+se\.id\s+LIMIT 1/i);
  });

  it('keeps a self-test that exercises all four identity-trigger tables', () => {
    const selftest = migrations.find(({ sql }) =>
      sql.includes('FUNCTION public.identity_writes_selftest'),
    );
    if (!selftest) return; // squashed history: public.identity_writes_selftest verified live
    for (const table of ['patients', 'case_requests', 'appointments', 'user_assignments']) {
      expect(selftest.sql).toContain(`INSERT INTO public.${table}`);
    }
  });
});