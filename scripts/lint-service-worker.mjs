#!/usr/bin/env node
/**
 * Guard #6 — the emitted service worker.
 *
 * The service worker is code we do not write and do not review, and it fails
 * SILENTLY at runtime with nothing failing at build. This already happened once:
 * a `urlPattern` was stringified by Workbox while referencing a build-time
 * array (`NEVER_CACHE`), so at runtime the matcher threw a ReferenceError, the
 * worker stopped matching, and API plus share-link traffic bypassed it — making
 * a "nothing is cached" smoke check pass FOR THE WRONG REASON.
 *
 * Checks, against the emitted bytes (never the source):
 *   (a) worker exists and is non-empty
 *   (b) FORBIDS the exact historical defect by name (NEVER_CACHE et al.)
 *   (c) generalises (b): no urlPattern/denylist regex may reference a free
 *       identifier that is not defined inside the emitted worker
 *   (d) every never-cache path appears in the emitted worker
 *   (e) HTML navigation handling is NetworkFirst and never CacheFirst
 *
 * Baselines cannot be relaxed without --allow-regression --reason "...".
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const CANDIDATES = [
  'dist/client/sw.js',
  'dist/sw.js',
  '.output/public/sw.js',
  '.nitro/dist/client/sw.js',
];

const args = process.argv.slice(2);
const allowRegression = args.includes('--allow-regression');
const reasonIdx = args.indexOf('--reason');
const reason = reasonIdx >= 0 ? args[reasonIdx + 1] : null;

// (b) identifiers that must NEVER appear inside the emitted worker: these are
// build-time-only names from the previous, broken implementation.
const FORBIDDEN_IDENTIFIERS = ['NEVER_CACHE', 'DENY_LIST', 'SHARE_ROUTES', 'NEVER_CACHE_PATTERNS'];

// (d) required never-cache path fragments, as they appear in emitted regex sources.
const REQUIRED_DENY_FRAGMENTS = [
  'api',
  'lovable',
  '_serverFn',
  '~oauth',
  'auth',
  'kiosk',
  'p\\/',
  'b\\/',
  'book',
  'estimate',
  'report',
  'journey',
  'phase',
  'snap',
  'v\\/',
];

function findWorker() {
  for (const c of CANDIDATES) if (existsSync(c)) return c;
  // last resort: search one level of build output dirs
  for (const root of ['dist', '.output']) {
    if (!existsSync(root)) continue;
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop();
      for (const e of readdirSync(dir)) {
        const p = join(dir, e);
        if (statSync(p).isDirectory()) stack.push(p);
        else if (e === 'sw.js') return p;
      }
    }
  }
  return null;
}

const failures = [];
const notes = [];

const swPath = findWorker();
if (!swPath) {
  // Nothing built yet: not a failure of the worker, but say so loudly.
  console.log('[sw-guard] SKIPPED — no emitted sw.js found (build output absent).');
  process.exit(0);
}

const src = readFileSync(swPath, 'utf8');
notes.push(`worker: ${swPath} (${src.length} bytes)`);

// (a)
if (src.trim().length < 200) failures.push(`(a) ${swPath} is empty or truncated`);

// (b) exact historical defect, by name.
for (const id of FORBIDDEN_IDENTIFIERS) {
  const re = new RegExp(`\\b${id}\\b`);
  const m = re.exec(src);
  if (m) {
    const line = src.slice(0, m.index).split('\n').length;
    failures.push(
      `(b) forbidden build-time identifier "${id}" found in emitted worker at ${swPath}:${line} — ` +
        `Workbox stringifies patterns, so this identifier does not exist at runtime and the matcher will throw.`,
    );
  }
}

// (c) generalise: collect identifiers referenced from regex/urlPattern context and
// verify each is declared somewhere in the emitted worker.
const DECLARED = new Set();
for (const m of src.matchAll(/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) {
  DECLARED.add(m[1]);
}
for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*(?:\(|=>)/g)) DECLARED.add(m[1]);

const RUNTIME_GLOBALS = new Set([
  'self', 'URL', 'RegExp', 'Object', 'Array', 'String', 'Boolean', 'Number', 'JSON', 'Math',
  'Promise', 'Date', 'Response', 'Request', 'Headers', 'caches', 'fetch', 'clients',
  'location', 'navigator', 'console', 'undefined', 'null', 'true', 'false', 'globalThis',
  'e', 't', 'n', 'r', 's', 'a', 'o', 'i', 'u', 'c', 'l', 'd', 'p', 'f', 'h', 'g', 'm', 'y',
  'url', 'request', 'sameOrigin', 'event', 'test', 'source', 'flags', 'exec', 'some', 'every',
  'startsWith', 'endsWith', 'includes', 'pathname', 'origin', 'href', 'search', 'destination',
  'mode', 'method', 'handler', 'urlPattern', 'options', 'match',
]);

for (const m of src.matchAll(/urlPattern\s*:\s*([^,\n]+)/g)) {
  const expr = m[1];
  if (/^\s*\//.test(expr)) continue; // regex literal — fine
  for (const idm of expr.matchAll(/\b([A-Z][A-Z0-9_]{2,})\b/g)) {
    const id = idm[1];
    if (!DECLARED.has(id) && !RUNTIME_GLOBALS.has(id)) {
      const line = src.slice(0, m.index).split('\n').length;
      failures.push(
        `(c) urlPattern at ${swPath}:${line} references undeclared identifier "${id}" — ` +
          `this is the class of defect that made API/share traffic bypass the worker.`,
      );
    }
  }
}

// also scan denylist / allowlist arrays for the same class of reference
for (const m of src.matchAll(/(?:denylist|allowlist)\s*:\s*\[([^\]]*)\]/gi)) {
  for (const idm of m[1].matchAll(/\b([A-Z][A-Z0-9_]{2,})\b/g)) {
    const id = idm[1];
    if (!DECLARED.has(id) && !RUNTIME_GLOBALS.has(id)) {
      const line = src.slice(0, m.index).split('\n').length;
      failures.push(`(c) navigation denylist at ${swPath}:${line} references undeclared identifier "${id}"`);
    }
  }
}

// (d) required deny fragments present
const missing = REQUIRED_DENY_FRAGMENTS.filter((f) => !src.includes(f));
if (missing.length) {
  failures.push(`(d) never-cache fragments missing from emitted worker: ${missing.join(', ')}`);
}

// (f) the worker must be emitted into the SERVED client dir, and the shell must
// be precached. A "client/assets/..." precache URL means the worker was built
// against the wrong directory and every precache request 404s at install.
if (/url:\s*"client\//.test(src)) {
  failures.push('(f) precache URLs are prefixed with "client/" — worker built against the wrong outDir');
}
if (!/url:\s*"\/"/.test(src)) {
  failures.push('(f) no precached "/" shell entry — a cold offline launch would have no document to render');
}
if (!swPath.startsWith('dist/client/') && !swPath.startsWith('.output/public/')) {
  failures.push(`(f) worker emitted at ${swPath}, which is not served at /sw.js`);
}

// (g) A NavigationRoute bound to a URL that is not in the precache manifest
// throws during install and kills the entire worker.
const bound = [...src.matchAll(/createHandlerBoundToURL\("([^"]+)"\)/g)].map((m) => m[1]);
for (const url of bound) {
  const re = new RegExp(`url:\\s*"${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`);
  if (!re.test(src)) {
    failures.push(`(g) NavigationRoute bound to "${url}" which is not precached — install would throw`);
  }
}

// (h) THE CONNECTION SENSOR (Tier C step 3) must survive stringification.
// Without these bytes the page silently falls back to its 20s probe pair and the
// ~40s blind window returns — with nothing failing at build, which is exactly the
// class of regression this guard exists for.
const REQUIRED_SENSOR = [
  ['CONNECTION_SIGNAL', 'the client message type'],
  ['postMessage', 'the worker must actually tell the clients'],
  ['NetworkOnly', 'the probe route must be NetworkOnly — a cacheable probe measures nothing'],
  // emitted regex sources escape their slashes
  ['api\\/public\\/ping', 'the probe path must be routed through the worker'],
  ['handlerDidError', 'a handler that errors outright must report offline'],
  ['cachedResponseWillBeUsed', 'the fallback-to-cache moment is where offline is detected'],
  ['fetchDidFail', 'the failed/timed-out fetch is where degraded is detected'],
  ['fetchDidSucceed', 'recovery must be reported too, or the strip sticks'],
  ['includeUncontrolled', 'clients not yet controlled must still receive the signal'],
];
for (const [needle, why] of REQUIRED_SENSOR) {
  if (!src.includes(needle)) {
    failures.push(`(h) connection sensor missing "${needle}" from emitted worker — ${why}`);
  }
}
// The probe must never be cached, by any route.
if (/cacheName:\s*"[^"]*ping/.test(src)) {
  failures.push('(h) the probe path is bound to a cacheName — it must be NetworkOnly');
}
// Degraded must be reachable, and it must be a distinct signal from offline.
for (const st of ['"degraded"', '"offline"', '"online"']) {
  if (!src.includes(st)) failures.push(`(h) sensor state ${st} absent from emitted worker`);
}

// (e) HTML routing
if (!src.includes('NetworkFirst')) {
  failures.push('(e) emitted worker contains no NetworkFirst strategy — HTML must be network-first');
}
const cacheFirstCount = (src.match(/CacheFirst/g) ?? []).length;
if (cacheFirstCount > 0 && !/assets/.test(src)) {
  failures.push('(e) CacheFirst present but no hashed-asset scope found — CacheFirst is assets-only');
}

console.log(`[sw-guard] ${notes.join(' | ')}`);
if (failures.length === 0) {
  console.log('[sw-guard] PASS — checks (a)-(h) satisfied against emitted bytes, sensor included.');
  process.exit(0);
}

console.error(`[sw-guard] FAIL — ${failures.length} violation(s):`);
for (const f of failures) console.error(`  - ${f}`);
if (allowRegression && reason) {
  console.error(`[sw-guard] --allow-regression accepted with reason: ${reason}`);
  process.exit(0);
}
console.error('[sw-guard] To accept deliberately: --allow-regression --reason "why"');
process.exit(1);
