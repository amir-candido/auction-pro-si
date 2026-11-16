import { safeApiErrorMessage, StaffApiError } from './api-client.ts';
import type { StaffTenant } from './shell.ts';

export type SettlementRole = StaffTenant['role'];

export interface EditableSettlementValue {
  buyerPremiumRate: string | null;
  taxRate: string | null;
  taxBase: 'hammer' | 'premium' | 'hammer_plus_premium' | null;
  invoiceApprovalMode: 'approval_required' | 'automatic' | null;
  paymentTerms: string | null;
  invoiceFooter: string | null;
  revision: number;
}

export function editableSettlementForm<T extends EditableSettlementValue>(value: T) {
  return {
    buyerPremiumRate: value.buyerPremiumRate,
    taxRate: value.taxRate,
    taxBase: value.taxBase,
    invoiceApprovalMode: value.invoiceApprovalMode,
    paymentTerms: value.paymentTerms,
    invoiceFooter: value.invoiceFooter,
    expectedRevision: value.revision,
  };
}

export function canEditDefaults(role: SettlementRole): boolean {
  return role === 'account_owner';
}
export function canEditAuction(role: SettlementRole, frozen: boolean): boolean {
  return !frozen && (role === 'account_owner' || role === 'auction_manager');
}
export function displayRate(value: string | null): string {
  return value === null ? 'Not configured' : `${value}%`;
}
export function settlementErrorMessage(error: unknown): string {
  if (error instanceof StaffApiError) {
    if (error.code === 'settlement_configuration_conflict')
      return 'This configuration changed in another session. Reload it before saving again.';
    if (error.code === 'settlement_configuration_frozen')
      return 'This auction configuration is frozen and cannot be changed.';
    if (error.code === 'settlement_configuration_invalid')
      return 'Review the highlighted fields and enter valid settlement values.';
  }
  return safeApiErrorMessage(error);
}
