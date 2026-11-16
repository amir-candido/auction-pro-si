// Local prototype data only. This is not an authentication or authorization system.
const storageKey = 'auctionpro.demo.accounts.v1';
type DemoAccount = { email: string; password: string; role: 'bidder' | 'admin' };

function accounts(storage: Storage): DemoAccount[] {
  const value: unknown = JSON.parse(storage.getItem(storageKey) ?? '[]');
  if (
    !Array.isArray(value) ||
    !value.every(
      (account) =>
        account &&
        typeof account.email === 'string' &&
        typeof account.password === 'string' &&
        (account.role === 'bidder' || account.role === 'admin'),
    )
  )
    throw new Error('Invalid demo account data');
  return value;
}

export function createDemoBidder(storage: Storage, email: string, password: string): boolean {
  const existing = accounts(storage);
  const normalized = email.trim().toLowerCase();
  if (existing.some((account) => account.email === normalized && account.role === 'bidder'))
    return false;
  existing.push({ email: normalized, password, role: 'bidder' });
  storage.setItem(storageKey, JSON.stringify(existing));
  return true;
}

export function checkDemoBidder(storage: Storage, email: string, password: string): boolean {
  const normalized = email.trim().toLowerCase();
  return accounts(storage).some(
    (account) =>
      account.role === 'bidder' && account.email === normalized && account.password === password,
  );
}
