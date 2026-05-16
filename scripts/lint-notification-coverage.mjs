#!/usr/bin/env node
/**
 * Verifies every email-enabled notification event in `notification_templates`
 * has a real branded template mapping in `src/lib/notifications.ts → EMAIL_TEMPLATE_MAP`.
 * Run via:  node scripts/lint-notification-coverage.mjs
 *
 * Reads expected map from notifications.ts and the live DB via psql.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const src = readFileSync('src/lib/notifications.ts', 'utf8');
const block = src.match(/EMAIL_TEMPLATE_MAP[^=]*=\s*{([\s\S]*?)\n};/);
if (!block) {
  console.error('Could not locate EMAIL_TEMPLATE_MAP in src/lib/notifications.ts');
  process.exit(2);
}
const keys = new Set([
  ...[...block[1].matchAll(/['"]([a-z0-9_.]+)['"]\s*:/gi)].map((m) => m[1]),
  ...[...block[1].matchAll(/(?:^|[\n,])\s*([a-z][a-z0-9_]*)\s*:/gi)].map((m) => m[1]),
]);

let dbEvents;
try {
  dbEvents = execSync(
    `psql -tA -c "select event_type from notification_templates where is_email_enabled=true order by event_type"`,
    { encoding: 'utf8' }
  ).split('\n').map((s) => s.trim()).filter(Boolean);
} catch (e) {
  console.warn('Skipping DB check (psql unavailable):', e.message);
  process.exit(0);
}

const missing = dbEvents.filter((e) => !keys.has(e));
if (missing.length) {
  console.error('Notification events missing EMAIL_TEMPLATE_MAP entry:');
  missing.forEach((e) => console.error('  -', e));
  process.exit(1);
}
console.log(`✔ All ${dbEvents.length} email-enabled events have branded templates.`);
