import type { AppEnvironment } from '../../../packages/shared/src/index.ts';

export interface StaffShellConfig {
  apiBaseUrl: string;
  appEnv: AppEnvironment;
  localSynthetic?: boolean;
  hostedUiLoginUrl?: string;
}

export interface StaffUser {
  email: string;
  firstName: string | null;
  id: string;
  lastName: string | null;
}

export interface StaffTenant {
  companyName: string;
  membershipId: string;
  role: 'account_owner' | 'auction_manager' | 'finance_staff' | 'support_operator';
  slug: string;
  tenantId: string;
}

export interface StaffMeResponse {
  requestId: string;
  user: StaffUser;
}

export interface StaffTenantsResponse {
  requestId: string;
  tenants: StaffTenant[];
}

export const navigationItems = [
  { href: '/', text: 'Overview', type: 'link' as const },
  {
    href: '/auctions',
    text: 'Auctions',
    type: 'expandable-link-group' as const,
    items: [
      { href: '/auctions', text: 'Auction list', type: 'link' as const },
      { href: '/lots', text: 'Lots', type: 'link' as const },
    ],
  },
  {
    href: '/bidders',
    text: 'Bidders',
    type: 'expandable-link-group' as const,
    items: [
      { href: '/bidders/readiness', text: 'Readiness', type: 'link' as const },
      { href: '/bidders/proof-review', text: 'Proof review', type: 'link' as const },
    ],
  },
  { href: '/settlement', text: 'Settlement', type: 'link' as const },
  { href: '/audit', text: 'Audit', type: 'link' as const },
  { href: '/settings', text: 'Settings', type: 'link' as const },
];

export function selectedTenantStorageKey(config: StaffShellConfig, userId: string): string {
  return `auctionpro:${config.appEnv}:staff:${userId}:selected-tenant`;
}

export function selectAuthorizedTenant(
  tenants: StaffTenant[],
  tenantId: string,
): StaffTenant | undefined {
  return tenants.find((tenant) => tenant.tenantId === tenantId);
}

export function restoreAuthorizedTenant(
  tenants: StaffTenant[],
  storedTenantId: string | null,
): StaffTenant | undefined {
  return storedTenantId ? selectAuthorizedTenant(tenants, storedTenantId) : undefined;
}

export function environmentLabel(environment: AppEnvironment): string {
  return environment === 'production' ? 'Production' : environment;
}
