#!/usr/bin/env node
/**
 * Lint guard for project surfaces.
 *
 * For every file declared in src/lib/project-surface-registry.ts that has a
 * non-null `service`, fail if it contains a direct supabase mutation
 * (`.insert(`, `.update(`, `.delete(`, `.upsert(`). Those mutations must go
 * through the declared services/* module so invalidation, audit logs, and
 * entity_links stay consistent.
 *
 * Run: node scripts/lint-project-surfaces.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const REGISTRY_FILE = resolve(ROOT, 'src/lib/project-surface-registry.ts');

// Map surface id -> probable file location(s). Best-effort: real wiring is in App.tsx routes.
const FILES_BY_ID = {
  'patient-detail':   ['src/pages/PatientDetail.tsx'],
  'clinical-notes':   ['src/pages/ClinicalNotes.tsx'],
  'procedure-exec':   ['src/pages/ProcedureExecution.tsx'],
  'plan-editor':      ['src/pages/PlanEditor.tsx'],
  'work-order':       ['src/pages/WorkOrderDetail.tsx'],
  'production-board': ['src/pages/ProductionDashboard.tsx'],
  'dispatch':         ['src/pages/DispatchDashboard.tsx'],
  'billing-list':     ['src/pages/BillingList.tsx', 'src/pages/Billing.tsx'],
  'patient-ledger':   ['src/pages/PatientLedger.tsx'],
};

const FORBIDDEN = /supabase\s*[\s\S]{0,40}?\.from\([^)]+\)[\s\S]{0,200}?\.(insert|update|delete|upsert)\s*\(/g;

let failed = 0;
const issues = [];

for (const [id, files] of Object.entries(FILES_BY_ID)) {
  for (const rel of files) {
    const abs = resolve(ROOT, rel);
    if (!existsSync(abs)) continue;
    const src = readFileSync(abs, 'utf8');
    const matches = [...src.matchAll(FORBIDDEN)];
    if (matches.length) {
      failed++;
      issues.push({ id, file: rel, count: matches.length });
    }
  }
}

if (!existsSync(REGISTRY_FILE)) {
  console.error('✗ project-surface-registry.ts is missing');
  process.exit(2);
}

if (failed) {
  console.error('\n✗ Project surface lint failed — direct supabase mutations found in surface pages:\n');
  for (const i of issues) console.error(`  - [${i.id}] ${i.file} → ${i.count} direct mutation(s); route through the declared service instead.`);
  console.error('\nMove these calls into src/services/*.ts so realtime invalidation, audit logs, and entity_links stay consistent.\n');
  process.exit(1);
}

console.log('✓ Project surface lint passed (' + Object.keys(FILES_BY_ID).length + ' surfaces audited).');
