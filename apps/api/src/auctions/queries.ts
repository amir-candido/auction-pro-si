import type { Pool, PoolClient } from 'pg';
import type { SaveAuctionRequest } from '../../../../contracts/auctions.ts';

const projection = `id, title, description, closes_at AS "closesAt", collection_location AS "collectionLocation", collection_instructions AS "collectionInstructions", starts_at AS "startsAt", time_zone AS "timeZone", terms,
  terms_version AS "termsVersion", currency, buyer_premium_percent AS "buyerPremiumPercent",
  deposit_required AS "depositRequired", deposit_amount_cents AS "depositAmountCents", published_at AS "publishedAt"`;

export async function listPublic(pool: Pool) {
  return (
    await pool.query(`SELECT ${projection} FROM auction_app.auction ORDER BY published_at, id`)
  ).rows;
}

export async function readPublic(pool: Pool, id: string) {
  return (await pool.query(`SELECT ${projection} FROM auction_app.auction WHERE id = $1`, [id]))
    .rows[0];
}

export async function listStaff(client: PoolClient) {
  const access = await client.query('SELECT account_id FROM auction_app.staff_account');
  if (!access.rowCount) {
    const error = new Error('denied') as Error & { code: string };
    error.code = '42501';
    throw error;
  }
  return (
    await client.query(
      `SELECT id, status, version, currency, seller_id AS "sellerId", title, description, closes_at AS "closesAt", collection_location AS "collectionLocation", collection_instructions AS "collectionInstructions", starts_at AS "startsAt", time_zone AS "timeZone", terms, buyer_premium_percent AS "buyerPremiumPercent", deposit_required AS "depositRequired", deposit_amount_cents AS "depositAmountCents", default_opening_bid_cents AS "defaultOpeningBidCents", default_bid_increment_cents AS "defaultBidIncrementCents", soft_close_window_seconds AS "softCloseWindowSeconds", soft_close_duration_seconds AS "softCloseDurationSeconds", soft_close_cap AS "softCloseCap", closing_type AS "closingType", closing_scope AS "closingScope" FROM auction_app.auction ORDER BY id`,
    )
  ).rows;
}

export async function createDraft(client: PoolClient, currency?: string) {
  return { id: currency === undefined
    ? (await client.query('SELECT auction_app.create_draft() AS id')).rows[0].id
    : (await client.query('SELECT auction_app.create_draft_with_currency($1) AS id', [currency])).rows[0].id };
}

export async function saveAuction(
  client: PoolClient,
  id: string,
  version: number,
  body: SaveAuctionRequest,
) {
  const result = await client.query('SELECT auction_app.save_draft($1, $2, $3::jsonb) AS version', [
    id,
    version,
    JSON.stringify(body),
  ]);
  return { version: result.rows[0].version };
}

export async function publishDraft(client: PoolClient, id: string, version: number) {
  const result = await client.query('SELECT auction_app.publish_draft($1, $2) AS version', [
    id,
    version,
  ]);
  return { version: result.rows[0].version };
}
