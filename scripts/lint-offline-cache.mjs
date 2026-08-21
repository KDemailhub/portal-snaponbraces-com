#!/usr/bin/env node
/**
 * Guard #7 — offline read-cache allow-list.
 *
 * Asserts, structurally rather than by convention:
 *  1. Every saveSnapshot/readSnapshot/evictSnapshot/useOfflineSnapshot call site
 *     names a kind declared in src/lib/offline-cache-registry.ts.
 *  2. No call site passes a dynamic (non-literal) kind — a computed kind would
 *     let anything into IndexedDB.
 *  3. No forbidden table name appears in a cached payload builder file list
 *     (money documents, audit logs, staff directory).
 *  4. Only src/lib/offline-cache.ts opens the offline IndexedDB database.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'src';
const REGISTRY = 'src/lib/offline-cache-registry.ts';
const CACHE_IMPL = 'src/lib/offline-cache.ts';

const FORBIDDEN_KIND_WORDS = [
  'invoice', 'receipt', 'credit', 'estimate', 'ledger', 'payment',
  'audit', 'profiles', 'directory', 'entities', 'organisation',
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(p)) out.push(p);
  }
  return out;
}

const registrySrc = readFileSync(REGISTRY, 'utf8');
const kinds = [...registrySrc.matchAll(/^\s{2}'([a-z-]+)':\s*\{/gm)].map(m => m[1]);
if (kinds.length === 0) {
  console.error('Guard #7: could not parse any kinds from the registry.');
  process.exit(1);
}

const errors = [];

for (const k of kinds) {
  const lower = k.toLowerCase();
  const hit = FORBIDDEN_KIND_WORDS.find(w => lower.includes(w));
  if (hit) errors.push(`${REGISTRY}: kind '${k}' contains forbidden term '${hit}' — sensitive surfaces must not be offline-readable.`);
}

const files = walk(ROOT);
const CALL = /\b(saveSnapshot|readSnapshot|evictSnapshot|useOfflineSnapshot)\s*(?:<[^>]*>)?\s*\(\s*([^,)\n]+)/g;

for (const f of files) {
  const src = readFileSync(f, 'utf8');
  if (f !== CACHE_IMPL.replace(/\//g, '/') && src.includes('OFFLINE_CACHE_DB') && !f.endsWith('offline-cache-registry.ts')) {
    errors.push(`${f}: only ${CACHE_IMPL} may reference OFFLINE_CACHE_DB.`);
  }
  if (f.endsWith('offline-cache.ts') || f.endsWith('useOfflineSnapshot.ts')) continue;
  for (const m of src.matchAll(CALL)) {
    const arg = m[2].trim();
    const lit = arg.match(/^'([a-z-]+)'$/);
    if (!lit) {
      errors.push(`${f}: ${m[1]}() called with a non-literal kind (${arg}). The kind must be a string literal from the registry.`);
      continue;
    }
    if (!kinds.includes(lit[1])) {
      errors.push(`${f}: ${m[1]}() uses kind '${lit[1]}' which is not in the offline cache allow-list.`);
    }
  }
}

if (errors.length) {
  console.error('Guard #7 (offline read cache) FAILED:\n' + errors.map(e => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`Guard #7 (offline read cache) OK — ${kinds.length} allow-listed kinds: ${kinds.join(', ')}`);
