import type { Pool } from 'pg';

export type Identity = { provider: 'cognito'; pool: string; subject: string };

export async function readRegistration(pool: Pool, identity: Identity, id: string) {
  const client = await pool.connect();
  let discard = false;
  try {
    const baseline = await client.query(`SELECT
      current_setting('auctionpro.provider', true) AS provider,
      current_setting('auctionpro.pool', true) AS pool,
      current_setting('auctionpro.subject', true) AS subject`);
    if (Object.values(baseline.rows[0]).some((value) => value !== null && value !== '')) {
      discard = true;
      throw new Error('Contaminated database connection');
    }
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');
    await client.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      [identity.provider, identity.pool, identity.subject],
    );
    const result = await client.query(
      `SELECT review_status, rejection_reason, missing_requirements, next_action
      FROM auction_app.registration WHERE id = $1::uuid`,
      [id],
    );
    await client.query('COMMIT');
    return result.rows[0] as
      | {
          review_status: string;
          rejection_reason: string | null;
          missing_requirements: string[] | null;
          next_action: string | null;
        }
      | undefined;
  } catch (error) {
    // Never return a connection with uncertain transaction or session state to the pool.
    discard = true;
    throw error;
  } finally {
    client.release(discard);
  }
}
