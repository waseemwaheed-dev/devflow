import { createContext, useContext, type ReactNode } from 'react';
import type { Organization, Permission } from '../api/types';

interface OrgState {
  org: Organization;
  permissions: Permission[];
  can(p: Permission): boolean;
}

const OrgContext = createContext<OrgState | null>(null);

export function OrgProvider({ org, permissions, children }: { org: Organization; permissions: Permission[]; children: ReactNode }) {
  const value: OrgState = { org, permissions, can: (p) => permissions.includes(p) };
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg() {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used inside an organization route');
  return ctx;
}
