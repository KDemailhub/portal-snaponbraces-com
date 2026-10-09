#!/usr/bin/env node
/**
 * lint-route-access — proves src/lib/route-access.ts still mirrors the real
 * page gates in src/routes/_shell. If a gate changes and the table does not,
 * some surface starts offering (or hiding) a link that does not match the page.
 */
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'src/routes/_shell';
const TABLE = 'src/lib/route-access.ts';

function routePathFor(src) {
  const m = src.match(/createFileRoute\(\s*["']([^"']+)["']/);
  if (!m) return null;
  let p = m[1].replace('/_shell', '') || '/';
  p = p.replace(/\/index$/, '') || '/';
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}

const actual = {};
// Pages gated by a permission (requirePermission) rather than a role list: the
// table entry is still the grid key / loading fallback, so it is not stale.
const permissionGated = new Set();
for (const f of fs.readdirSync(DIR)) {
  if (!f.endsWith('.tsx')) continue;
  const src = fs.readFileSync(path.join(DIR, f), 'utf8');
  const p = routePathFor(src);
  if (!p) continue;
  const m = src.match(/allowedRoles=\{\[([^\]]*)\]/s);
  if (!m) {
    if (/requirePermission=\{/.test(src)) permissionGated.add(p);
    continue;
  }
  actual[p] = m[1]
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
    .sort();
}

const tableSrc = fs.readFileSync(TABLE, 'utf8');
const body = tableSrc.slice(tableSrc.indexOf('ROUTE_ROLES'), tableSrc.indexOf('/** Strip query'));
const declared = {};
for (const m of body.matchAll(/'([^']+)':\s*\[([^\]]*)\]/g)) {
  declared[m[1]] = m[2]
    .split(',')
    .map((s) => s.trim().replace(/^'|'$/g, ''))
    .filter(Boolean)
    .sort();
}

const problems = [];
for (const [p, roles] of Object.entries(actual)) {
  if (!declared[p]) problems.push(`missing from route-access.ts: ${p} -> [${roles.join(', ')}]`);
  else if (declared[p].join(',') !== roles.join(',')) {
    problems.push(`role list differs for ${p}: page=[${roles.join(', ')}] table=[${declared[p].join(', ')}]`);
  }
}
for (const p of Object.keys(declared)) {
  if (!actual[p] && !permissionGated.has(p)) problems.push(`stale entry in route-access.ts (no page gate): ${p}`);
}

if (problems.length) {
  console.error('lint-route-access: route gates and route-access.ts disagree');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`lint-route-access: OK (${Object.keys(actual).length} gated pages match)`);
