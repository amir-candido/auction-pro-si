import type { StaffAuction, SaveAuctionRequest } from '../../../../contracts/publication.ts';

import type { StaffRequest } from '../staff-session.ts';

export class PublicationError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function publicationClient(request: StaffRequest) {
  async function operation<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await request(path, init);
    if (!response.ok) {
      const message =
        response.status === 403
          ? 'Your staff account is not active.'
          : response.status === 409
            ? 'This auction changed or is unavailable. Reload the list and select it again before retrying.'
            : response.status === 400
              ? 'Check the auction details, including the start time, time zone, premium and deposit.'
              : 'The auction service is unavailable.';
      throw new PublicationError(response.status, message);
    }
    return response.json() as Promise<T>;
  }
  return {
    listAuctions: () => operation<StaffAuction[]>('/staff/auctions'),
    createDraft: () => operation<{ id: string }>('/staff/auctions', { method: 'POST' }),
    deleteDraft: (id: string, version: number) =>
      operation<{ deleted: boolean }>(`/staff/auctions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: JSON.stringify({ version }),
      }),
    createWithDetails: (details: SaveAuctionRequest) =>
      operation<{ id: string; version: number }>('/staff/auctions', {
        method: 'POST',
        body: JSON.stringify(details),
      }),
    saveAuction: (id: string, details: SaveAuctionRequest) =>
      operation<{ version: number }>(`/staff/auctions/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(details),
      }),
    publishAuction: (id: string, version: number) =>
      operation<{ version: number }>(`/staff/auctions/${encodeURIComponent(id)}/publish`, {
        method: 'POST',
        body: JSON.stringify({ version }),
      }),
  };
}
