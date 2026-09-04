#!/usr/bin/env node
/**
 * Guard for notification / alert / activity links.
 *
 * Three bugs shipped because a link string did not match any real page
 * (`/production/:id`, `/workorder/`, `/admin/team`) or dropped the record id
 * (`/case-submission?focus=<id>` — the page reads a path param, not a query).
 *
 * This script parses the generated route tree and validates every `link:`
 * literal in the app, plus every path in src/lib/notification-links.ts.
 * Run:  node scripts/lint-notification-links.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const routeSrc = readFileSync('src/routeTree.gen.ts', 'utf8');
const routes = [...routeSrc.matchAll(/fullPath: '([^']+)'/g)].map((m) => m[1]);
if (routes.length < 20) {
  console.error('Could not read routes from src/routeTree.gen.ts');
  process.exit(2);
}

const norm = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
const routePatterns = routes.map((r) =>
  norm(r)
    .split('/')
    .map((seg) => (seg.startsWith('$') ? '*' : seg))
    .join('/'),
);

/** A literal link resolves when its shape matches some route, params aside. */
function resolves(pathname) {
  const shape = norm(pathname)
    .split('/')
    .map((seg) => (seg.includes('${') || seg.startsWith(':') ? '*' : seg))
    .join('/');
  return routePatterns.some((rp) => {
    const a = rp.split('/');
    const b = shape.split('/');
    if (a.length !== b.length) return false;
    return a.every((seg, i) => seg === '*' || b[i] === '*' || seg === b[i]);
  });
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'routeTree.gen.ts') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

const files = walk('src');
const problems = [];

for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const matches = [
      ...line.matchAll(/link:\s*[`'"](\/[^`'"]*)[`'"]/g),
      ...(file.endsWith('notification-links.ts')
        ? line.matchAll(/return\s*[`'"](\/[^`'"]*)[`'"]|=>\s*[`'"](\/[^`'"]*)[`'"]|:\s*"(\/[^"]*)"/g)
        : []),
    ];
    for (const m of matches) {
      const raw = m[1] || m[2] || m[3];
      if (!raw) continue;
      const [pathname, query] = raw.split('?');
      if (!resolves(pathname)) {
        problems.push(`${file}:${i + 1}  ${raw}  → no page matches this path`);
        continue;
      }
      // A record id smuggled into a query string is the "?focus=" class of bug.
      if (query && /\$\{/.test(query) && !/\$\{/.test(pathname)) {
        problems.push(
          `${file}:${i + 1}  ${raw}  → record id is in the query string; use a path param via notificationLink()`,
        );
      }
    }
  });
}

if (problems.length) {
  console.error('Broken notification/alert links:');
  problems.forEach((p) => console.error('  -', p));
  console.error('\nBuild links with notificationLink() from src/lib/notification-links.ts.');
  process.exit(1);
}
console.log(`✔ All notification links resolve against ${routes.length} routes.`);
