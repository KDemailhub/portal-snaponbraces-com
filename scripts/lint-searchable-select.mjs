#!/usr/bin/env node
/**
 * lint-searchable-select — a long dropdown without search fails the check.
 *
 * Rule: a file that renders more than THRESHOLD literal <SelectItem> entries
 * with the plain shadcn <Select> must use <SearchableSelect> instead.
 *
 * Files not yet converted live in scripts/searchable-select.baseline.json. The
 * baseline may only SHRINK: adding a file, or raising the count for an existing
 * one, fails unless run with --allow-baseline-raise and --reason "...". Same
 * guard shape as lint-uncapped-queries / lint-schema-drift, for the same reason:
 * a baseline that silently drifts upward is not a baseline.
 *
 * KNOWN LIMITS — this guard is a floor, not a proof:
 *  - it counts LITERAL <SelectItem> per FILE, not per control, so a file with
 *    three 9-item selects and a file with one 27-item select look identical;
 *  - it cannot see options built from `.map()` over live data (entities,
 *    people, presets, invoices), which are the lists that actually grow past
 *    8 rows in production. Those must be converted by review, not by count;
 *  - native <select>, aliased imports and selects composed in helper
 *    functions are invisible to it.
 * Treat a clean run as "no NEW static long dropdown", nothing stronger.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const THRESHOLD = 8;
const BASELINE = 'scripts/searchable-select.baseline.json';
const args = process.argv.slice(2);
const allowRaise = args.includes('--allow-baseline-raise');
const reason = (() => {
  const i = args.indexOf('--reason');
  return i >= 0 ? args[i + 1] : null;
})();
const write = args.includes('--write');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(p)) out.push(p);
  }
  return out;
}

const offenders = {};
for (const file of walk('src')) {
  if (file.endsWith('ui/select.tsx') || file.endsWith('ui/searchable-select.tsx')) continue;
  const src = readFileSync(file, 'utf8');
  if (!/from ['"]@\/components\/ui\/select['"]/.test(src)) continue;
  const count = (src.match(/<SelectItem\b/g) || []).length;
  if (count > THRESHOLD) offenders[file] = count;
}

let baseline = {};
try { baseline = JSON.parse(readFileSync(BASELINE, 'utf8')); } catch { /* first run */ }

if (write) {
  writeFileSync(BASELINE, `${JSON.stringify(offenders, null, 2)}\n`);
  console.log(`searchable-select baseline written: ${Object.keys(offenders).length} files`);
  process.exit(0);
}

const violations = [];
for (const [file, count] of Object.entries(offenders)) {
  const allowed = baseline[file];
  if (allowed === undefined) {
    violations.push(`NEW long dropdown without search: ${file} (${count} options > ${THRESHOLD}) — use <SearchableSelect>`);
  } else if (count > allowed) {
    violations.push(`${file} grew from ${allowed} to ${count} literal options — convert it to <SearchableSelect> instead of adding more`);
  }
}

const fixed = Object.keys(baseline).filter((f) => !(f in offenders));

if (violations.length && !allowRaise) {
  console.error('\nlint-searchable-select FAILED\n');
  for (const v of violations) console.error(`  - ${v}`);
  console.error('\nEither convert the dropdown, or re-run with --allow-baseline-raise --reason "why".\n');
  process.exit(1);
}
if (violations.length && allowRaise) {
  if (!reason) {
    console.error('--allow-baseline-raise requires --reason "why this long dropdown may stay plain"');
    process.exit(1);
  }
  console.warn(`baseline raise allowed. Reason: ${reason}`);
}

console.log(`lint-searchable-select OK — ${Object.keys(offenders).length} unconverted, ${fixed.length} converted since baseline.`);
if (fixed.length) {
  console.log('Converted (run with --write to shrink the baseline):');
  for (const f of fixed) console.log(`  + ${f}`);
}
