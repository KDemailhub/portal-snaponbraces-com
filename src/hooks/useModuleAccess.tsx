import { createContext, useContext } from 'react';

export type ModuleAccess = 'full' | 'read' | 'domain' | 'none';

interface ModuleAccessContextValue {
  access: ModuleAccess;
}

export const ModuleAccessContext = createContext<ModuleAccessContextValue>({ access: 'full' });

export function useModuleAccess() {
  return useContext(ModuleAccessContext);
}
