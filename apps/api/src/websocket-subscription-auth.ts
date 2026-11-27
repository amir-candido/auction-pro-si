import type { QueryResult, QueryResultRow } from 'pg';
import type { WebSocketConnection } from './websocket-registry.ts';

interface QueryClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export async function authorizeWebSocketSubscription(
  client: QueryClient,
  connection: Pick<WebSocketConnection, 'actorType' | 'actorUserId' | 'auctionId' | 'tenantId'>,
): Promise<boolean> {
  if (connection.actorType === 'bidder') {
    const result = await client.query<{ allowed: boolean }>(
      `
      select exists (
        select 1 from auction_registrations ar
        join bidder_profiles bp on bp.id = ar.bidder_profile_id and bp.tenant_id = ar.tenant_id
          and bp.user_id = ar.user_id
        join users u on u.id = ar.user_id
        where ar.tenant_id = $1 and ar.auction_id = $2 and ar.user_id = $3
          and ar.registration_status = 'approved' and bp.status = 'active' and u.status = 'active'
      ) as allowed`,
      [connection.tenantId, connection.auctionId, connection.actorUserId],
    );
    return result.rows[0]?.allowed === true;
  }
  const result = await client.query<{ allowed: boolean }>(
    `
    select exists (
      select 1 from staff_memberships sm
      join users u on u.id = sm.user_id
      join tenants t on t.id = sm.tenant_id
      where sm.tenant_id = $1 and sm.user_id = $2
        and sm.status = 'active' and u.status = 'active' and t.status = 'active'
    ) as allowed`,
    [connection.tenantId, connection.actorUserId],
  );
  return result.rows[0]?.allowed === true;
}
