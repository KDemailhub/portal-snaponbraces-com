#!/usr/bin/env node
/**
 * lint-searchable-select — a long dropdown without search fails the check.
 *
 * Rule: a single <Select> control that renders more than THRESHOLD literal
 * <SelectItem> entries must use <SearchableSelect> instead.
 *
 * Counting is PER CONTROL, not per file. The earlier per-file version could not
 * tell three short 5-option selects apart from one 15-option select, so its
 * baseline named 15 files whose individual dropdowns were all short — search on
 * a 4-item list is noise, and converting them would have been busywork.
 *
 * Files not yet converted live in scripts/searchable-select.baseline.json,
 * keyed "path#index" (index = which <Select> in the file). The baseline may only
 * SHRINK: adding an entry, or raising a count, fails unless run with
 * --allow-baseline-raise and --reason "...".
 *
 * KNOWN LIMITS — this guard is a floor, not a proof:
 *  - options built from `.map()` over live data (entities, people, presets,
 *    invoices) are reported under "dynamic" but cannot be counted; those must be
 *    converted by review, not by count;
 *  - native <select>, aliased imports and selects composed in helper functions
 *    are invisible to it.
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
const showDynamic = args.includes('--dynamic');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(p)) out.push(p);
  }
  return out;
}

/** Split a file into individual <Select …> … </Select> blocks. */
function selectBlocks(src) {
  const blocks = [];
  const open = /<Select(\s|>)/g;
  let m;
  while ((m = open.exec(src))) {
    const start = m.index;
    const end = src.indexOf('</Select>', start);
    if (end === -1) break;
    blocks.push(src.slice(start, end));
    open.lastIndex = end;
  }
  return blocks;
}

const offenders = {};
const dynamic = [];
for (const file of walk('src')) {
  if (file.endsWith('ui/select.tsx') || file.endsWith('ui/searchable-select.tsx')) continue;
  const src = readFileSync(file, 'utf8');
  if (!/from ['"]@\/components\/ui\/select['"]/.test(src)) continue;
  selectBlocks(src).forEach((block, i) => {
    const count = (block.match(/<SelectItem\b/g) || []).length;
    if (count > THRESHOLD) offenders[`${file}#${i}`] = count;
    if (/\.map\(/.test(block)) dynamic.push(`${file}#${i}`);
  });
}

let baseline = {};
try { baseline = JSON.parse(readFileSync(BASELINE, 'utf8')); } catch { /* first run */ }

if (write) {
  writeFileSync(BASELINE, `${JSON.stringify(offenders, null, 2)}\n`);
  console.log(`searchable-select baseline written: ${Object.keys(offenders).length} controls`);
  process.exit(0);
}

const violations = [];
for (const [key, count] of Object.entries(offenders)) {
  const allowed = baseline[key];
  if (allowed === undefined) {
    violations.push(`NEW long dropdown without search: ${key} (${count} options > ${THRESHOLD}) — use <SearchableSelect>`);
  } else if (count > allowed) {
    violations.push(`${key} grew from ${allowed} to ${count} options — convert it to <SearchableSelect> instead of adding more`);
  }
}

const fixed = Object.keys(baseline).filter((k) => !(k in offenders));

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

console.log(`lint-searchable-select OK — ${Object.keys(offenders).length} unconverted controls, ${fixed.length} converted since baseline.`);
if (fixed.length) {
  console.log('Converted (run with --write to shrink the baseline):');
  for (const f of fixed) console.log(`  + ${f}`);
}
console.log(`${dynamic.length} controls build options from live data (review, not counted)${showDynamic ? ':' : ' — run with --dynamic to list.'}`);
if (showDynamic) for (const d of dynamic) console.log(`  ~ ${d}`);
