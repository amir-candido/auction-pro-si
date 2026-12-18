import type { Pool } from 'pg';
import { withIdentity, type Identity } from './identity-transaction.ts';

export async function readRegistration(pool: Pool, identity: Identity, id: string) {
  return withIdentity(pool, identity, 'read', async (client) => {
    const result = await client.query(
      `SELECT review_status, rejection_reason, missing_requirements, next_action
      FROM auction_app.registration WHERE id = $1::uuid`,
      [id],
    );
    return result.rows[0] as
      | {
          review_status: string;
          rejection_reason: string | null;
          missing_requirements: string[] | null;
          next_action: string | null;
        }
      | undefined;
  });
}
