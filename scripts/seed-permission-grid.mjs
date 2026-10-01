#!/usr/bin/env node
/**
 * seed-permission-grid — fills the `permissions` and `role_permissions` tables
 * so the saved grid matches the access the app ships with.
 *
 * Why: the grid is the single source of truth for what opens and what is
 * allowed. On a fresh workspace it is empty, which means every non-admin role
 * can see nothing. This script writes:
 *
 *   1. one `route.open.<page>` permission per page in ROUTE_ROLES, granted to
 *      exactly the roles named in that page's gate;
 *   2. one row per feature permission the code actually checks
 *      (`rg "can('module','action')"`), granted per MODULE_ROLES below;
 *   3. resource-level rows (e.g. clinical.edit.findings) so an administrator
 *      can tighten a sub-area later — no extra grant is implied by their
 *      existence.
 *
 * Idempotent: existing (module, action, resource) rows and existing grants are
 * left alone, so re-running only fills gaps. Run with:
 *   node scripts/seed-permission-grid.mjs [--dry]
 */
import { readFileSync } from 'node:fs';

const DRY = process.argv.includes('--dry');
const URL_BASE = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing');
  process.exit(1);
}

/** Read ROUTE_ROLES straight out of the source of truth. */
function readRouteRoles() {
  const src = readFileSync(new URL('../src/lib/route-access.ts', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('ROUTE_ROLES: Record<string, AppRole[]> = {') );
  const out = {};
  for (const m of body.matchAll(/'([^']+)':\s*\[([^\]]*)\]/g)) {
    out[m[1]] = m[2].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
  }
  return out;
}

const ALL_STAFF = ['coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts'];
const CLIENTS = ['lab', 'clinic', 'user'];

/**
 * Feature access per module: `full` gets view/create/edit (+ the extra actions
 * listed), `view` gets view only. Admin is not listed anywhere — it
 * short-circuits in code and in SQL.
 */
const MODULE_ROLES = {
  clinical:   { full: ['doctor', 'coordinator'], view: ['receptionist', 'customer_agent'], extra: ['approve', 'delete'] },
  design:     { full: ['designer'], view: ['production', 'coordinator'] },
  production: { full: ['production', 'coordinator'], view: ['designer', 'dispatch', 'accounts', 'customer_agent'], extra: ['approve'] },
  dispatch:   { full: ['dispatch', 'coordinator'], view: ['production', 'accounts', 'customer_agent'] },
  invoicing:  { full: ['accounts', 'receptionist'], view: ['coordinator', 'sales', 'customer_agent', ...CLIENTS, 'doctor'], extra: ['approve', 'export'] },
  finance:    { full: ['accounts'], view: ['coordinator'], extra: ['administer', 'export'] },
  crm:        { full: ['sales', 'customer_agent', 'coordinator'], view: [], extra: ['delete'] },
  communications: { full: [...ALL_STAFF, ...CLIENTS], view: [] },
  assets:     { full: ['coordinator', 'production', 'designer', 'customer_agent', 'doctor', 'receptionist'], view: CLIENTS, extra: ['download'] },
  kanban:     { full: ['coordinator', 'customer_agent', 'sales'], view: ['doctor', 'receptionist', 'accounts'] },
  audit:      { full: [], view: ['coordinator', 'production', 'designer', 'dispatch', 'accounts', 'customer_agent'] },
  settings:   { full: [], view: [] },
  presets:    { full: ['coordinator'], view: ['accounts', 'doctor'] },
  kiosk:      { full: ['receptionist'], view: [] },
  inventory:  { full: ['production', 'coordinator', 'receptionist'], view: ['dispatch', 'accounts'], only: undefined },
  // Clinic doctors raise purchase requests (approval-gated) but do not edit stock.
  
  knowledge:  { full: ['coordinator'], view: ['doctor', 'customer_agent', 'production'] },
  vendor:     { full: ['accounts', 'doctor', 'receptionist'], view: ['coordinator'] },
  analytics:  { full: [], view: ['accounts', 'coordinator'] },
  appointments: { full: ['receptionist', 'coordinator', 'doctor'], view: [] },
  delegation: { full: [], view: [], only: { assign: ['coordinator', 'doctor', 'receptionist', 'production'] } },
  tools:      { full: [], view: [...ALL_STAFF, ...CLIENTS] },
  critical_transitions: { full: [], view: [] },
  storefront: { full: ['accounts', 'receptionist', 'sales'], view: ['coordinator', 'doctor', ...CLIENTS], extra: ['manage'] },
  // Share links: who may create/copy a public link and change its PIN/expiry.
  sharing:    { full: [], view: [], only: { manage: ['coordinator', 'doctor', 'accounts', 'receptionist'] } },
};

/** Resource-level rows the code checks; created so they are editable, not granted. */
/** Extra single grants beyond the module tiers. */
const EXTRA_GRANTS = [['doctor','invoicing','create'],['doctor','inventory','view'],['doctor','inventory','create']];

const RESOURCE_ROWS = [
  ['clinical', 'edit', 'findings'], ['clinical', 'delete', 'findings'],
  ['clinical', 'edit', 'procedures'], ['clinical', 'edit', 'consents'],
  ['communications', 'create', 'internal'], ['communications', 'edit', 'internal'],
  ['production', 'edit', 'job', ['designer']], ['production', 'edit', 'dispatch'],
  ['production', 'edit', 'inventory'], ['production', 'view', 'vendor_identity'],
  ['finance', 'view', 'lot_costs'], ['finance', 'view', 'vendor_cost'],
  ['settings', 'administer', 'templates'],
];

function rowsToSeed() {
  const perms = []; // { module, action, resource, roles: [] }
  const routeRoles = readRouteRoles();
  for (const [key, roles] of Object.entries(routeRoles)) {
    perms.push({ module: 'route', action: 'open', resource: key, roles });
  }
  for (const [mod, def] of Object.entries(MODULE_ROLES)) {
    const full = def.full || [];
    const view = def.view || [];
    if (def.only) {
      for (const [action, roles] of Object.entries(def.only)) perms.push({ module: mod, action, resource: null, roles });
      continue;
    }
    perms.push({ module: mod, action: 'view', resource: null, roles: [...new Set([...full, ...view])] });
    for (const action of ['create', 'edit']) perms.push({ module: mod, action, resource: null, roles: full });
    for (const action of def.extra || []) perms.push({ module: mod, action, resource: null, roles: full });
  }
  for (const [role, module, action] of EXTRA_GRANTS) perms.push({ module, action, resource: null, roles: [role] });
  for (const [module, action, resource, roles = []] of RESOURCE_ROWS) perms.push({ module, action, resource, roles });
  return perms;
}

async function rest(path, init = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: KEY, Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json', Prefer: 'return=representation',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const keyOf = (m, a, r) => `${m}|${a}|${r ?? ''}`;

const existingPerms = await rest('permissions?select=id,module,action,resource');
const byKey = new Map(existingPerms.map((p) => [keyOf(p.module, p.action, p.resource), p.id]));
const existingGrants = new Set(
  (await rest('role_permissions?select=role,permission_id,scope')).map((g) => `${g.role}|${g.permission_id}`),
);

const wanted = rowsToSeed();
const newPerms = wanted.filter((w) => !byKey.has(keyOf(w.module, w.action, w.resource)));

console.log(`permissions: ${existingPerms.length} existing, ${newPerms.length} to create`);
if (!DRY && newPerms.length) {
  for (let i = 0; i < newPerms.length; i += 200) {
    const chunk = newPerms.slice(i, i + 200).map((w) => ({
      module: w.module, action: w.action, resource: w.resource,
      description: w.module === 'route' ? `Open ${w.resource}` : `${w.module} ${w.action}${w.resource ? ` (${w.resource})` : ''}`,
    }));
    const created = await rest('permissions', { method: 'POST', body: JSON.stringify(chunk) });
    for (const p of created) byKey.set(keyOf(p.module, p.action, p.resource), p.id);
  }
}

const grants = [];
for (const w of wanted) {
  const id = byKey.get(keyOf(w.module, w.action, w.resource));
  if (!id) continue;
  for (const role of w.roles) {
    if (role === 'admin' || role === 'patient') continue;
    if (existingGrants.has(`${role}|${id}`)) continue;
    grants.push({ role, permission_id: id, scope: 'global' });
    existingGrants.add(`${role}|${id}`);
  }
}
console.log(`role_permissions: ${grants.length} to create`);
if (!DRY && grants.length) {
  for (let i = 0; i < grants.length; i += 300) {
    await rest('role_permissions', { method: 'POST', body: JSON.stringify(grants.slice(i, i + 300)) });
  }
}
console.log(DRY ? 'dry run — nothing written' : 'done');
