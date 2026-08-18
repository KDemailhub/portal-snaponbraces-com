#!/usr/bin/env node
/**
 * Guardrail #3 — fail the build when app code references a table or column
 * that does not exist in the database.
 *
 * Source of truth: src/integrations/supabase/types.ts (generated from the live
 * schema). Every `Row: { ... }` block gives the real column list per table/view.
 *
 * Coverage (stated plainly, see docs/mcp-api-audit.md):
 *   - Covers `.from("literal")` chains whose column references are string
 *     literals: `.select("a, b")` and filter/order columns.
 *   - Covers WRITE paths: object-literal keys passed to `.insert()`,
 *     `.update()` and `.upsert()`, checked against the generated Insert/Update
 *     column union for that table (only the first argument; upsert option
 *     objects such as `{ onConflict }` are not columns and are ignored).
 *   - Covers `.rpc("literal", { ... })`: the function name must exist in
 *     Database['public']['Functions'], and every literal argument key must be
 *     accepted by at least one overload.
 *   - Does NOT cover: dynamic table/column names built from variables or
 *     template literals, columns inside raw SQL strings, spread payloads
 *     (`{ ...row }`), computed keys, payloads passed as a variable, nested
 *     jsonb sub-keys, and rpc names built at runtime. Those are counted and
 *     reported as `skipped` in the summary line so the blind spot is visible.
 *
 * Ratchet: scripts/schema-drift.baseline.json — fails when the count goes UP.
 *
 * Run: node scripts/lint-schema-drift.mjs [--strict] [--update-baseline] [--list]
 */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const TYPES = join(SRC, 'integrations/supabase/types.ts');
const BASELINE_FILE = join(ROOT, 'scripts/schema-drift.baseline.json');
const STRICT = process.argv.includes('--strict');
const UPDATE = process.argv.includes('--update-baseline');
const LIST = process.argv.includes('--list') || STRICT;

/* ---------- 1. schema map from generated types ---------- */
function buildSchema() {
  const src = readFileSync(TYPES, 'utf8');
  const map = new Map();
  const tableRe = /^ {6}([a-z0-9_]+): \{\n {8}Row: \{\n([\s\S]*?)\n {8}\}/gm;
  let m;
  while ((m = tableRe.exec(src))) {
    const cols = new Set();
    for (const line of m[2].split('\n')) {
      const c = /^\s{10}([a-z0-9_]+)\??:/.exec(line);
      if (c) cols.add(c[1]);
    }
    if (cols.size) map.set(m[1], cols);
  }
  return map;
}
const schema = buildSchema();

/**
 * Writable column map: union of the generated `Insert:` and `Update:` blocks per
 * table. A write payload key must exist in one of those (Row is not enough —
 * generated columns appear in Row but not Insert; conversely Insert/Update are
 * what PostgREST accepts).
 */
function buildWritable() {
  const src = readFileSync(TYPES, 'utf8');
  const map = new Map();
  const blockRe = /^ {6}([a-z0-9_]+): \{\n([\s\S]*?)\n {6}\}/gm;
  let m;
  while ((m = blockRe.exec(src))) {
    const body = m[2];
    const cols = new Set();
    for (const key of ['Insert', 'Update']) {
      const b = new RegExp(`^ {8}${key}: \\{\\n([\\s\\S]*?)\\n {8}\\}`, 'm').exec(body);
      if (!b) continue;
      for (const line of b[1].split('\n')) {
        const c = /^\s{10}"?([a-z0-9_]+)"?\??:/.exec(line);
        if (c) cols.add(c[1]);
      }
    }
    if (cols.size) map.set(m[1], cols);
  }
  return map;
}
const writable = buildWritable();

/** RPC name -> set of accepted argument names (union across overloads). */
function buildFunctionArgs() {
  const src = readFileSync(TYPES, 'utf8');
  const start = src.indexOf('    Functions: {');
  const end = src.indexOf('    Enums: {', start);
  if (start === -1) return new Map();
  const section = src.slice(start, end === -1 ? src.length : end);
  const map = new Map();
  // Line-oriented parse: each function starts at indent 6 and its body ends at
  // the next indent-6 `}`. Regex spanning is unreliable here because Returns
  // blocks contain their own closing braces at deeper indents.
  const lines = section.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const one = /^ {6}([a-z0-9_]+): \{ Args: (.*?); Returns:/.exec(lines[i]);
    if (one) {
      const names = new Set();
      for (const c of one[2].matchAll(/([a-z0-9_]+)\??:/gi)) names.add(c[1]);
      map.set(one[1], names);
      continue;
    }
    const open = /^ {6}([a-z0-9_]+): \{$/.exec(lines[i]);
    // overloaded function: `name:` followed by `| { Args: ... }` union members
    const union = /^ {6}([a-z0-9_]+):$/.exec(lines[i]);
    if (union) {
      let body = '';
      for (let j = i + 1; j < lines.length; j++) {
        if (/^ {6}[a-z0-9_]+:/.test(lines[j]) || /^ {4}\}/.test(lines[j])) break;
        body += `${lines[j]}\n`;
      }
      const names = new Set();
      for (const seg of body.split(/Args:/).slice(1)) {
        const head = seg.split(/Returns:/)[0];
        for (const c of head.matchAll(/([a-z0-9_]+)\??:/gi)) names.add(c[1]);
      }
      map.set(union[1], names);
      continue;
    }
    if (!open) continue;
    let body = '';
    for (let j = i + 1; j < lines.length; j++) {
      if (/^ {6}\}/.test(lines[j])) break;
      body += `${lines[j]}\n`;
    }
    const names = new Set();
    const ai = body.indexOf('Args:');
    if (ai !== -1) {
      const ri = body.indexOf('Returns:', ai);
      const argsText = body.slice(ai + 5, ri === -1 ? body.length : ri);
      for (const c of argsText.matchAll(/([a-z0-9_]+)\??:/gi)) names.add(c[1]);
    }
    map.set(open[1], names);
  }
  return map;
}
const fnArgs = buildFunctionArgs();
if (schema.size === 0) {
  console.error('[lint-schema-drift] could not parse types.ts — aborting without a verdict.');
  process.exit(1);
}

/* ---------- 2. walk source ---------- */
const IGNORE_FILES = new Set([
  'src/integrations/supabase/types.ts',
  'src/lib/query-cap.ts', // JSDoc usage example, not a live query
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

const FILTERS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'overlaps', 'order'];
const violations = [];
let checkedRefs = 0;
let skippedDynamic = 0;
let checkedWriteKeys = 0;
let checkedRpcArgs = 0;
let skippedWrites = 0;

/** Text of the balanced call argument starting at the '(' index. */
function argText(src, openParen) {
  let depth = 0;
  let quote = null;
  for (let i = openParen; i < src.length && i < openParen + 6000; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth === 0) return src.slice(openParen + 1, i); }
  }
  return null;
}

/**
 * Top-level keys of an object literal (or array of object literals).
 * Nested object values are ignored. Spreads and computed keys are reported as
 * `skipped` — the guard cannot see through them.
 */
function payloadKeys(text) {
  const keys = [];
  let skipped = 0;
  let depth = 0;
  let quote = null;
  let dynamic = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { depth--; if (depth === 0) break; continue; }
    if (depth !== 1) continue;
    if (text.startsWith('...', i)) { skipped++; dynamic = true; i += 2; continue; }
    if (ch === '[') { skipped++; dynamic = true; continue; }
    const m = /^(?:["']([A-Za-z0-9_]+)["']|([A-Za-z0-9_$]+))\s*:/.exec(text.slice(i));
    // a key only follows `{` or `,` — this rejects ternary `cond ? a : b` colons
    let j = i - 1;
    while (j >= 0 && /\s/.test(text[j])) j--;
    if (m && (j < 0 || text[j] === '{' || text[j] === ',')) {
      keys.push(m[1] || m[2]);
      i += m[0].length - 1;
    }
  }
  return { keys, skipped, dynamic };
}

function columnTokens(selectArg) {
  // strip embedded resource bodies: "a, rel(x, y)" → "a, rel"
  let depth = 0;
  let out = '';
  for (const ch of selectArg) {
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { depth--; continue; }
    if (depth === 0) out += ch;
  }
  return out
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      // alias:col  → col ; col::cast → col ; drop modifiers
      let s = t.includes(':') ? t.slice(t.indexOf(':') + 1) : t;
      s = s.split('::')[0].split('.')[0].split('!')[0].trim();
      return s;
    })
    .filter((s) => s && s !== '*' && s !== 'count' && /^[a-z0-9_]+$/i.test(s));
}

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  if (IGNORE_FILES.has(rel)) continue;
  const src = readFileSync(file, 'utf8');
  const lineOfSrc = (idx) => src.slice(0, idx).split('\n').length;

  /* ---- RPC argument names ---- */
  const rpcRe = /\.rpc\(\s*(['"`])([^'"`$]*)\1\s*(,)?/g;
  let r;
  while ((r = rpcRe.exec(src))) {
    const name = r[2];
    if (!/^[a-z0-9_]+$/.test(name)) { skippedWrites++; continue; }
    const accepted = fnArgs.get(name);
    if (!accepted) {
      violations.push({ file: rel, line: lineOfSrc(r.index), kind: 'rpc', table: 'rpc', ref: name });
      continue;
    }
    if (!r[3]) continue; // no-arg call
    const open = src.indexOf('(', r.index);
    const text = argText(src, open);
    if (!text) { skippedWrites++; continue; }
    const comma = text.indexOf(',');
    const payload = comma === -1 ? '' : text.slice(comma + 1).trim();
    if (!payload.startsWith('{')) { if (payload) skippedWrites++; continue; }
    const { keys, skipped } = payloadKeys(payload);
    skippedWrites += skipped;
    for (const k of keys) {
      checkedRpcArgs++;
      if (!accepted.has(k)) {
        violations.push({ file: rel, line: lineOfSrc(r.index), kind: 'rpc-arg', table: name, ref: k });
      }
    }
  }

  if (!src.includes('.from(')) continue;

  const fromRe = /\.from\(\s*(['"`])([^'"`$]*)\1\s*\)/g;
  let f;
  while ((f = fromRe.exec(src))) {
    const table = f[2];
    const lineOf = (idx) => src.slice(0, idx).split('\n').length;
    if (!/^[a-z0-9_]+$/.test(table)) { skippedDynamic++; continue; }
    const cols = schema.get(table);
    if (!cols) {
      // unknown table: could be a non-Supabase .from() (e.g. array helper) — only
      // flag when the chain looks like a Supabase query.
      const tail = src.slice(f.index, f.index + 400);
      if (/\.select\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(tail)) {
        violations.push({ file: rel, line: lineOf(f.index), kind: 'table', table, ref: table });
      }
      continue;
    }
    // chain = text until a statement boundary
    // Bound the chain at the next `.from(` so a neighbouring query's columns
    // are never attributed to this table (that produced false positives).
    const nextFrom = src.indexOf('.from(', f.index + 6);
    const hardEnd = Math.min(f.index + 1600, nextFrom === -1 ? src.length : nextFrom);
    const chain = src.slice(f.index, hardEnd).split(/;|\n\s*(?:const|let|return|if|await)\s/)[0];

    const selRe = /\.select\(\s*(['"`])([\s\S]*?)\1/g;
    let s;
    while ((s = selRe.exec(chain))) {
      if (s[1] === '`' && s[2].includes('${')) { skippedDynamic++; continue; }
      for (const col of columnTokens(s[2])) {
        checkedRefs++;
        if (!cols.has(col) && !schema.has(col)) {
          violations.push({ file: rel, line: lineOf(f.index + s.index), kind: 'column', table, ref: col });
        }
      }
    }

    const filtRe = new RegExp(`\\.(${FILTERS.join('|')})\\(\\s*(['"\`])([^'"\`]+)\\2`, 'g');
    let g;
    while ((g = filtRe.exec(chain))) {
      const raw = g[3].trim();
      // `.eq("phases.patient_id")` filters an embedded resource — not this table.
      if (raw.includes('.') && schema.has(raw.split('.')[0])) continue;
      const ref = raw.split('.')[0].split('->')[0].trim();
      if (!/^[a-z0-9_]+$/.test(ref)) { skippedDynamic++; continue; }
      checkedRefs++;
      if (!cols.has(ref)) {
        violations.push({ file: rel, line: lineOf(f.index + g.index), kind: 'filter', table, ref });
      }
    }

    /* ---- write payload keys: .insert() / .update() / .upsert() ---- */
    const wcols = writable.get(table) ?? cols;
    const writeRe = /\.(insert|update|upsert)\(/g;
    let w;
    while ((w = writeRe.exec(chain))) {
      const text = argText(chain, w.index + w[0].length - 1);
      if (text === null) { skippedWrites++; continue; }
      const trimmed = text.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) { skippedWrites++; continue; }
      const { keys, skipped } = payloadKeys(trimmed.startsWith('[') ? trimmed.slice(1) : trimmed);
      skippedWrites += skipped;
      for (const k of keys) {
        checkedWriteKeys++;
        if (!wcols.has(k)) {
          violations.push({ file: rel, line: lineOf(f.index + w.index), kind: w[1], table, ref: k });
        }
      }
    }
  }
}

const count = violations.length;

if (UPDATE) {
  let prev = Number.POSITIVE_INFINITY;
  if (existsSync(BASELINE_FILE)) {
    try { prev = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).max ?? Number.POSITIVE_INFINITY; } catch { /* ignore */ }
  }
  if (count > prev) {
    console.error(
      `\n[lint-schema-drift] REFUSED — --update-baseline may only LOWER the baseline.\n` +
        `Current baseline is ${prev}; this run counts ${count}. Schema drift has a hard zero-drift\n` +
        `baseline and cannot be raised: fix the column/table names instead.\n`,
    );
    process.exit(1);
  }
  writeFileSync(BASELINE_FILE, `${JSON.stringify({ max: count }, null, 2)}\n`);
  console.log(`[lint-schema-drift] baseline updated to ${count}.`);
  process.exit(0);
}

let baseline = 0;
if (!STRICT && existsSync(BASELINE_FILE)) {
  try { baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).max ?? 0; } catch { baseline = 0; }
}

const summary =
  `${checkedRefs} read-path column references, ${checkedWriteKeys} write payload keys ` +
  `(insert/update/upsert) and ${checkedRpcArgs} rpc argument names checked across ` +
  `${schema.size} tables/views and ${fnArgs.size} functions; ` +
  `${skippedDynamic} dynamic read references and ${skippedWrites} dynamic write references ` +
  `(spreads, computed keys, variable payloads) not statically checkable`;

if (LIST || count > baseline) {
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}  ${v.table}.${v.ref}  (${v.kind} does not exist)`);
  }
}

if (count > baseline) {
  console.error(`\n[lint-schema-drift] ${count} references to non-existent tables/columns — baseline allows ${baseline}.`);
  console.error(`${summary}`);
  console.error('Fix: check the real column names in src/integrations/supabase/types.ts.\n');
  process.exit(1);
}

if (count < baseline) {
  console.log(`[lint-schema-drift] OK — ${count} drifted references, down from baseline ${baseline}. Lower it: node scripts/lint-schema-drift.mjs --update-baseline`);
  console.log(summary);
  process.exit(0);
}

console.log(count === 0
  ? `[lint-schema-drift] OK — no drifted references. ${summary}`
  : `[lint-schema-drift] OK — ${count} drifted references, at baseline (no new ones). ${summary}`);
