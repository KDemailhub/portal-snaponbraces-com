#!/usr/bin/env node
/**
 * Phase B guardrail — fail the build when any Supabase `.from(...).select(...)`
 * chain is missing a `.limit(...)`, `.maybeSingle()`, `.single()`, `.range()`,
 * or a `capped(...)` wrapper.
 *
 * Why: Supabase silently caps queries at 1000 rows. An unbounded list query
 * on a growing table balloons egress and DB CPU. The `capped()` helper in
 * src/lib/query-cap.ts enforces a 200-row default.
 *
 * Ratchet mode: the current backlog is recorded in
 * scripts/uncapped-queries.baseline.json. The check fails when the count goes
 * UP, so no new unbounded query can land while we pay the backlog down. When
 * the count goes DOWN, it tells you to lower the baseline.
 *
 * Run:  node scripts/lint-uncapped-queries.mjs
 *       node scripts/lint-uncapped-queries.mjs --strict   (fail on any violation)
 *       node scripts/lint-uncapped-queries.mjs --update-baseline
 */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const BASELINE_FILE = join(ROOT, 'scripts/uncapped-queries.baseline.json');
const STRICT = process.argv.includes('--strict');
const UPDATE = process.argv.includes('--update-baseline');
const ALLOW_FILES = new Set([
  'src/lib/query-cap.ts',
  'src/integrations/supabase/client.ts',
  'src/integrations/supabase/types.ts',
]);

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

  // Match `.from('table').select(...)` chains that span up to ~1200 chars,
  // then check whether the same chain contains a guard before terminating in
  // `;`, `await`, return, or another statement.
  const re = /\.from\(\s*['"`][^'"`]+['"`]\s*\)[\s\S]{0,1500}?\.select\(([\s\S]*?)\)([\s\S]{0,1500}?)(?=;|\n\s*\}|\n\s*const |\n\s*let |\n\s*return |\n\s*await |$)/g;
  let m;
  while ((m = re.exec(src))) {
    const tail = m[2] || '';
    const fullChain = m[0];
    const hasGuard =
      /\.limit\s*\(/.test(tail) ||
      /\.maybeSingle\s*\(/.test(tail) ||
      /\.single\s*\(/.test(tail) ||
      /\.range\s*\(/.test(tail) ||
      /\.count\s*:\s*['"]exact['"]/.test(tail) ||
      /head\s*:\s*true/.test(fullChain);
    // also accept if the whole expression is wrapped in capped(...)
    const wrappedInCapped = /capped\s*\(/.test(src.slice(Math.max(0, m.index - 50), m.index + fullChain.length + 5));
    if (!hasGuard && !wrappedInCapped) {
      const line = src.slice(0, m.index).split('\n').length;
      violations.push({ file: rel, line, snippet: fullChain.slice(0, 200).replace(/\s+/g, ' ') });
    }
  }
}

const count = violations.length;

if (UPDATE) {
  writeFileSync(BASELINE_FILE, `${JSON.stringify({ max: count }, null, 2)}\n`);
  console.log(`[lint-uncapped-queries] baseline updated to ${count}.`);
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

const FIX_HINT =
  'Fix: add .limit(N), .maybeSingle(), .single(), .range(), or wrap with capped() from src/lib/query-cap.ts.';

if (count > baseline) {
  console.error(
    `\n[lint-uncapped-queries] ${count} unbounded .select() calls — baseline allows ${baseline}.` +
      `\nNew unbounded queries were added. Bound them before merging.\n`,
  );
  for (const v of violations.slice(0, 10000)) {
    console.error(`  ${v.file}:${v.line}  ${v.snippet}…`);
  }
  if (count > 40) console.error(`  …and ${count - 40} more`);
  console.error(`\n${FIX_HINT}\n`);
  process.exit(1);
}

if (count < baseline) {
  console.log(
    `[lint-uncapped-queries] OK — ${count} unbounded calls, down from baseline ${baseline}.\n` +
      'Lower the baseline: node scripts/lint-uncapped-queries.mjs --update-baseline',
  );
  process.exit(0);
}

console.log(
  count === 0
    ? '[lint-uncapped-queries] OK — every .select() call is bounded.'
    : `[lint-uncapped-queries] OK — ${count} unbounded calls, at baseline (no new ones).`,
);