#!/usr/bin/env node
/**
 * Soft-delete guardrail — fails the build when a LIST read of a soft-deletable
 * table forgets the "not deleted" filter.
 *
 * Convention lives in src/lib/soft-delete.ts (parsed at runtime, so the two can
 * never drift) and is documented in docs/soft-delete-convention.md.
 *
 * A site is considered OK when the query chain contains the table's
 * authoritative column, calls aliveOnly()/excludeDeleted(), resolves a single
 * known row (.single()/.maybeSingle()), is a write, or carries an explicit
 * `soft-delete-ok:` escape comment on/above the line.
 *
 * Ratchet mode mirrors lint-uncapped-queries.mjs.
 *   node scripts/lint-soft-delete.mjs
 *   node scripts/lint-soft-delete.mjs --strict
 *   node scripts/lint-soft-delete.mjs --update-baseline
 */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const BASELINE_FILE = join(ROOT, 'scripts/soft-delete.baseline.json');
const STRICT = process.argv.includes('--strict');
const UPDATE = process.argv.includes('--update-baseline');
const JSON_OUT = process.argv.includes('--json');

// Files that legitimately read deleted rows (archive / restore / data-quality).
const ALLOW_FILES = new Set([
  'src/lib/soft-delete.ts',
  'src/pages/AdminArchives.tsx',
  'src/pages/AdminDataQuality.tsx',
  'src/lib/restore.server.ts',
  'src/integrations/supabase/types.ts',
]);

// --- parse the registry out of src/lib/soft-delete.ts -----------------------
const regSrc = readFileSync(join(SRC, 'lib/soft-delete.ts'), 'utf8');
const block = regSrc.match(/export const SOFT_DELETE[^=]*=\s*{([\s\S]*?)\n};/);
if (!block) {
  console.error('[lint-soft-delete] could not parse SOFT_DELETE registry');
  process.exit(2);
}
const REGISTRY = {};
for (const m of block[1].matchAll(
  /^\s*([a-z_]+):\s*\{\s*column:\s*'([a-z_]+)'\s*,\s*kind:\s*'([a-z+]+)'/gm,
)) {
  REGISTRY[m[1]] = { column: m[2], kind: m[3] };
}
const TABLES = Object.keys(REGISTRY).filter((t) => REGISTRY[t].kind !== 'archive');
if (!TABLES.length) {
  console.error('[lint-soft-delete] registry parsed empty');
  process.exit(2);
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else if (/\.(ts|tsx)$/.test(name)) acc.push(full);
  }
  return acc;
}

const violations = [];

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  if (ALLOW_FILES.has(rel)) continue;
  const src = readFileSync(file, 'utf8');
  if (!src.includes('.from(')) continue;
  const lines = src.split('\n');

  const re = /\.from\(\s*['"`]([a-z_]+)['"`]\s*\)([\s\S]{0,1200}?)(?=;|\n\s*\}|\n\s*const |\n\s*let |\n\s*return |\n\s*await |$)/g;
  let m;
  while ((m = re.exec(src))) {
    const table = m[1];
    if (!TABLES.includes(table)) continue;
    const chain = m[2] || '';
    if (!/\.select\s*\(/.test(chain)) continue; // writes / rpc
    if (/\.(insert|update|upsert|delete)\s*\(/.test(chain)) continue;

    const spec = REGISTRY[table];
    const line = src.slice(0, m.index).split('\n').length;
    const near = [lines[line - 2] || '', lines[line - 1] || ''].join('\n');

    const ok =
      chain.includes(spec.column) ||
      /aliveOnly\s*\(/.test(chain) ||
      /\.maybeSingle\s*\(|\.single\s*\(/.test(chain) ||
      /soft-delete-ok/.test(near) ||
      /soft-delete-ok/.test(chain);

    if (!ok) {
      violations.push({
        file: rel,
        line,
        table,
        column: spec.column,
        snippet: `.from('${table}')${chain}`.slice(0, 160).replace(/\s+/g, ' '),
      });
    }
  }
}

const count = violations.length;

if (JSON_OUT) {
  console.log(JSON.stringify(violations, null, 2));
  process.exit(0);
}

if (UPDATE) {
  writeFileSync(BASELINE_FILE, `${JSON.stringify({ max: count }, null, 2)}\n`);
  console.log(`[lint-soft-delete] baseline updated to ${count}.`);
  process.exit(0);
}

let baseline = 0;
if (!STRICT && existsSync(BASELINE_FILE)) {
  try {
    baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).max ?? 0;
  } catch {
    baseline = 0;
  }
}

const HINT =
  'Fix: filter the table\'s authoritative column, wrap with aliveOnly() from src/lib/soft-delete.ts, ' +
  'or add a `// soft-delete-ok: <reason>` comment when reading deleted rows is intentional.';

if (count > baseline) {
  console.error(
    `\n[lint-soft-delete] ${count} unfiltered soft-delete reads — baseline allows ${baseline}.\n`,
  );
  for (const v of violations.slice(0, 40)) {
    console.error(`  ${v.file}:${v.line}  ${v.table} (needs ${v.column})  ${v.snippet}…`);
  }
  if (count > 40) console.error(`  …and ${count - 40} more`);
  console.error(`\n${HINT}\n`);
  process.exit(1);
}

if (count < baseline) {
  console.log(
    `[lint-soft-delete] OK — ${count} unfiltered reads, down from baseline ${baseline}.\n` +
      'Lower the baseline: node scripts/lint-soft-delete.mjs --update-baseline',
  );
  process.exit(0);
}

console.log(
  count === 0
    ? '[lint-soft-delete] OK — every soft-deletable read is filtered.'
    : `[lint-soft-delete] OK — ${count} unfiltered reads, at baseline (no new ones).`,
);
