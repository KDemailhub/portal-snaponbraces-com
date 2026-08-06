/**
 * useModuleAccent — maps the active route to a module-accent CSS variable name.
 * Returns the bare token (e.g. 'mod-clinical'); consumers wrap with hsl(var(--…)).
 * Subtle by design: only used by Layout (2px top strip) and Sidebar section labels.
 */
import { useLocation } from '@/lib/router-compat';
import { useMemo } from 'react';

export type ModuleKey =
  | 'clinical'
  | 'billing'
  | 'production'
  | 'dispatch'
  | 'crm'
  | 'admin'
  | 'resources';

const MAP: Array<[RegExp, ModuleKey]> = [
  [/^\/(billing|finance)/, 'billing'],
  [/^\/(production|inventory|jobs)/, 'production'],
  [/^\/dispatch/, 'dispatch'],
  [/^\/(crm|team)/, 'crm'],
  [/^\/(admin|audit-logs|settings|exports|archives|impersonat)/, 'admin'],
  [/^\/(resources|knowledge|kb)/, 'resources'],
  [/^\/(patient|plan|clinical|appointments|consent|aligner|procedure|journey|case|graph)/, 'clinical'],
];

export function getModuleForPath(path: string): ModuleKey {
  for (const [re, key] of MAP) if (re.test(path)) return key;
  return 'clinical';
}

export function useModuleAccent(): { module: ModuleKey; cssVar: string } {
  const { pathname } = useLocation();
  return useMemo(() => {
    const m = getModuleForPath(pathname);
    return { module: m, cssVar: `--mod-${m}` };
  }, [pathname]);
}
