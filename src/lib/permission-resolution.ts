/** Mirrors has_permission after its tenant module and admin checks. */
export function resolvePermissionKeys(
  grants: ReadonlySet<string>,
  overrides: ReadonlyMap<string, boolean>,
  module: string,
  action: string,
  resource?: string,
): boolean {
  const moduleKey = `${module}.${action}`;
  if (resource) {
    const resourceKey = `${moduleKey}.${resource}`;
    const specific = overrides.get(resourceKey);
    if (specific !== undefined) return specific;
  }
  const general = overrides.get(moduleKey);
  if (general !== undefined) return general;
  return grants.has(moduleKey) || Boolean(resource && grants.has(`${moduleKey}.${resource}`));
}