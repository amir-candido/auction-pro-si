export function invoiceDashboardPolicy(role: string, auctionStatus: string) {
  const preClose = auctionStatus !== 'closed' && auctionStatus !== 'cancelled';
  return {
    actionAllowed: role !== 'support_operator',
    preClose,
    showInvoices: !preClose,
  };
}

export function invoiceSelection<T extends { id: string }>(items: T[], maxSelection: number): T[] {
  return items.slice(0, maxSelection);
}
