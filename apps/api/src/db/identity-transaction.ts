import type { Pool, PoolClient } from 'pg';

export type Identity = { provider: 'cognito'; pool: string; subject: string };

export async function withIdentity<T>(
  pool: Pool,
  identity: Identity,
  mode: 'read' | 'write',
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    const baseline = await client.query(`SELECT
      current_setting('auctionpro.provider', true) AS provider,
      current_setting('auctionpro.pool', true) AS pool,
      current_setting('auctionpro.subject', true) AS subject`);
    if (Object.values(baseline.rows[0]).some((value) => value !== null && value !== ''))
      throw new Error('Contaminated database connection');
    await client.query(
      mode === 'read' ? 'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY' : 'BEGIN',
    );
    await client.query(
      `SELECT set_config('auctionpro.provider', $1, true),
      set_config('auctionpro.pool', $2, true), set_config('auctionpro.subject', $3, true)`,
      [identity.provider, identity.pool, identity.subject],
    );
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // Never return a connection with uncertain transaction or session state to the pool.
    discard = true;
    throw error;
  } finally {
    client.release(discard);
  }
}
