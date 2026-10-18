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
 * The ratchet only turns one way. `--update-baseline` REFUSES to raise the
 * number. Raising it needs a deliberate, recorded decision:
 *   node scripts/lint-uncapped-queries.mjs --raise-baseline --reason "why"
 * which stamps the reason, date and previous value into the baseline file.
 *
 * Run:  node scripts/lint-uncapped-queries.mjs
 *       node scripts/lint-uncapped-queries.mjs --strict   (fail on any violation)
 *       node scripts/lint-uncapped-queries.mjs --update-baseline   (lower only)
 */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const BASELINE_FILE = join(ROOT, 'scripts/uncapped-queries.baseline.json');
const STRICT = process.argv.includes('--strict');
const UPDATE = process.argv.includes('--update-baseline');
const RAISE = process.argv.includes('--raise-baseline');
const REASON = (() => {
  const i = process.argv.indexOf('--reason');
  return i >= 0 ? (process.argv[i + 1] ?? '').trim() : '';
})();
const ALLOW_FILES = new Set([
  'src/lib/query-cap.ts',
  // Builder pass-through helper: it receives a builder and returns it, so the
  // cap belongs at the call site, not here.
  'src/lib/soft-delete.ts',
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
    // `.insert(...).select('id')`, `.update(...).select('id')`,
    // `.delete().select('id')` and `.upsert(...)` are writes that echo back the
    // affected rows so the caller can detect an RLS refusal. Row limits do not
    // apply to those; skip them instead of forcing a meaningless `.limit()`.
    const head = fullChain.slice(0, fullChain.indexOf('.select('));
    if (/\.(insert|update|upsert|delete)\s*\(/.test(head)) continue;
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
// Signature = file + hash of the whitespace-normalised chain (line-number independent),
// so swapping one fixed query for a new one is still caught.
const sigOf = (v) => `${v.file}#${createHash('sha1').update(v.snippet).digest('hex').slice(0, 12)}`;
for (const v of violations) v.sig = sigOf(v);
let allowedSigs = null;
if (existsSync(BASELINE_FILE)) {
  try { const a = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).allowed; if (Array.isArray(a)) allowedSigs = a; } catch {}
}

let currentBaseline = Number.POSITIVE_INFINITY;
if (existsSync(BASELINE_FILE)) {
  try {
    currentBaseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).max ?? Number.POSITIVE_INFINITY;
  } catch {
    currentBaseline = Number.POSITIVE_INFINITY;
  }
}

if (UPDATE || RAISE) {
  const raising = Number.isFinite(currentBaseline) && count > currentBaseline;

  if (raising && !RAISE) {
    console.error(
      `\n[lint-uncapped-queries] REFUSED — --update-baseline may only LOWER the baseline.` +
        `\nBaseline is ${currentBaseline}; this run counts ${count}, i.e. ${count - currentBaseline} new unbounded ` +
        `quer${count - currentBaseline === 1 ? 'y' : 'ies'}.` +
        `\nBound them (see the list above), or, if they are genuinely unbounded, record the decision:` +
        `\n  node scripts/lint-uncapped-queries.mjs --raise-baseline --reason "<why each one must be unbounded>"\n`,
    );
    process.exit(1);
  }

  if (RAISE && raising && REASON.length < 20) {
    console.error(
      '\n[lint-uncapped-queries] REFUSED — --raise-baseline needs --reason "<at least 20 chars>"' +
        ' explaining why each new query must be unbounded.\n',
    );
    process.exit(1);
  }

  const payload = { max: count, allowed: violations.map((v) => v.sig).sort() };
  if (raising) {
    payload.raisedFrom = currentBaseline;
    payload.raisedOn = new Date().toISOString().slice(0, 10);
    payload.reason = REASON;
  }
  writeFileSync(BASELINE_FILE, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(
    raising
      ? `[lint-uncapped-queries] baseline RAISED ${currentBaseline} → ${count}. Reason recorded: ${REASON}`
      : `[lint-uncapped-queries] baseline updated to ${count}.`,
  );
  process.exit(0);
}

let baseline = 0;
if (!STRICT && Number.isFinite(currentBaseline)) baseline = currentBaseline;

const FIX_HINT =
  'Fix: add .limit(N), .maybeSingle(), .single(), .range(), or wrap with capped() from src/lib/query-cap.ts.';

if (allowedSigs && !STRICT) {
  const budget = new Map();
  for (const a of allowedSigs) budget.set(a, (budget.get(a) ?? 0) + 1);
  const fresh = [];
  for (const v of violations) {
    const n = budget.get(v.sig) ?? 0;
    if (n > 0) budget.set(v.sig, n - 1); else fresh.push(v);
  }
  if (fresh.length) {
    console.error(`\n[lint-uncapped-queries] ${fresh.length} unbounded .select() call(s) not in the signature baseline:\n`);
    for (const v of fresh) console.error(`  ${v.file}:${v.line}  ${v.snippet}…`);
    console.error(`\n${FIX_HINT}\n`);
    process.exit(1);
  }
}

if (count > baseline) {
  console.error(
    `\n[lint-uncapped-queries] ${count} unbounded .select() calls — baseline allows ${baseline}.` +
      `\nNew unbounded queries were added. Bound them before merging.\n`,
  );
  for (const v of violations.slice(0, 40)) {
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