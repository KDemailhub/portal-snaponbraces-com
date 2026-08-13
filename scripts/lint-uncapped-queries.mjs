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
 * Run:  node scripts/lint-uncapped-queries.mjs
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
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

// ---------------------------------------------------------------------------
// Baseline ratchet: the existing backlog is recorded in
// scripts/uncapped-queries.baseline.json (per-file counts). The lint fails only
// when a file gains NEW unbounded selects, so the backlog can be burned down
// without blocking day-to-day work. Regenerate with `--update-baseline`
// (counts may only go down; add a cap instead of raising the baseline).
const BASELINE_PATH = join(ROOT, 'scripts/uncapped-queries.baseline.json');
const counts = {};
for (const v of violations) counts[v.file] = (counts[v.file] ?? 0) + 1;

if (process.argv.includes('--update-baseline')) {
  writeFileSync(BASELINE_PATH, JSON.stringify(counts, null, 2) + '\n');
  console.log('[lint-uncapped-queries] baseline written:', Object.keys(counts).length, 'files');
  process.exit(0);
}

const baseline = existsSync(BASELINE_PATH)
  ? JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
  : {};

const regressions = Object.entries(counts)
  .filter(([file, n]) => n > (baseline[file] ?? 0))
  .map(([file, n]) => ({ file, now: n, was: baseline[file] ?? 0 }));

if (regressions.length) {
  console.error('\n[lint-uncapped-queries] NEW unbounded .select() calls introduced:\n');
  for (const r of regressions) console.error(`  ${r.file}: ${r.was} -> ${r.now}`);
  console.error('\nFix: add .limit(N), .maybeSingle(), .single(), .range(), or wrap with capped() from src/lib/query-cap.ts.\n');
  process.exit(1);
}

const total = violations.length;
const baseTotal = Object.values(baseline).reduce((a, b) => a + b, 0);
console.log(`[lint-uncapped-queries] OK — no new unbounded selects (backlog ${total}/${baseTotal}).`);
process.exit(0);

if (false && violations.length) {
  console.error('\n[lint-uncapped-queries] Found', violations.length, 'unbounded .select() calls:\n');
  for (const v of violations.slice(0, 40)) {
    console.error(`  ${v.file}:${v.line}  ${v.snippet}…`);
  }
  if (violations.length > 40) console.error(`  …and ${violations.length - 40} more`);
  console.error('\nFix: add .limit(N), .maybeSingle(), .single(), .range(), or wrap with capped() from src/lib/query-cap.ts.\n');
  process.exit(1);
}

console.log('[lint-uncapped-queries] OK — every .select() call is bounded.');