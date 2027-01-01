import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createFixture } from './support.ts';

test('the browser fixture starts without registration test auctions', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  try {
    assert.equal((await admin.query('SELECT id FROM auction_app.auction')).rowCount, 0);
  } finally {
    await admin.end();
    await fixture.close();
  }
});

test('staff database access recognizes only the currently active staff identity', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const staff = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [staffId]);
    await staff.connect();
    await staff.query('SET ROLE staff_runtime');
    assert.equal(
      (await staff.query('SELECT account_id FROM auction_app.staff_account')).rowCount,
      0,
    );
    await staff.query('BEGIN');
    await staff.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true),
      set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'staff-one', true)`,
      [issuer],
    );
    assert.equal(
      (await staff.query('SELECT account_id FROM auction_app.staff_account')).rowCount,
      1,
    );
    await staff.query('COMMIT');
    assert.equal(
      (await staff.query('SELECT account_id FROM auction_app.staff_account')).rowCount,
      0,
    );
    await staff.query('BEGIN');
    await staff.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true),
      set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'bidder-one', true)`,
      [fixture.config.issuer],
    );
    assert.equal(
      (await staff.query('SELECT account_id FROM auction_app.staff_account')).rowCount,
      0,
    );
    await staff.query('COMMIT');
    await admin.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [staffId]);
    await staff.query('BEGIN');
    await staff.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true),
      set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'staff-one', true)`,
      [issuer],
    );
    assert.equal(
      (await staff.query('SELECT account_id FROM auction_app.staff_account')).rowCount,
      0,
    );
    await staff.query('COMMIT');
  } finally {
    await staff.end();
    await admin.end();
    await fixture.close();
  }
});

test('an active staff member can create a private draft', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [staffId]);
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true),
      set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'staff-one', true)`,
      [issuer],
    );
    const result = await client.query('SELECT auction_app.create_draft() AS id');
    assert.ok(result.rows[0].id);
    await client.query('COMMIT');
    await client.query('RESET ROLE');
    await client.query('SET ROLE public_read');
    assert.equal(
      (await client.query('SELECT id FROM auction_app.auction WHERE id = $1', [result.rows[0].id]))
        .rowCount,
      0,
    );
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('staff can publish a complete draft and visitors see its terms', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [staffId]);
    const sellerId = (await admin.query("INSERT INTO auction_app.seller (name) VALUES ('Synthetic seller') RETURNING id")).rows[0].id;
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true), set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'staff-one', true)`,
      [issuer],
    );
    const draft = (await client.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
    await client.query('SELECT auction_app.save_draft($1, $2, $3::jsonb)', [
      draft,
      0,
      JSON.stringify({
        sellerId,
        title: 'Synthetic auction',
        description: 'Synthetic collection',
        closesAt: '2099-01-02T12:00:00Z',
        collectionLocation: 'Synthetic hall',
        collectionInstructions: 'Collect on Monday',
        startsAt: '2099-01-01T12:00:00Z',
        timeZone: 'America/Edmonton',
        terms: 'Synthetic terms',
        buyerPremiumPercent: '10',
        depositRequired: false,
      }),
    ]);
    await client.query('SELECT auction_app.publish_draft($1, $2)', [draft, 1]);
    await client.query('COMMIT');
    await client.query('RESET ROLE');
    await client.query('SET ROLE public_read');
    const result = await client.query(
      'SELECT title, terms, status, description, closes_at, collection_location, collection_instructions FROM auction_app.auction WHERE id = $1',
      [draft],
    );
    assert.deepEqual(result.rows, [
      {
        title: 'Synthetic auction',
        terms: 'Synthetic terms',
        status: 'published',
        description: 'Synthetic collection',
        closes_at: new Date('2099-01-02T12:00:00Z'),
        collection_location: 'Synthetic hall',
        collection_instructions: 'Collect on Monday',
      },
    ]);
    const audit = await admin.query(
      'SELECT action, actor_id FROM auction_app.publication_audit WHERE auction_id = $1 ORDER BY occurred_at',
      [draft],
    );
    assert.deepEqual(
      audit.rows.map((row) => row.action),
      ['created', 'edited', 'seller_changed', 'published'],
    );
    assert.ok(audit.rows.every((row) => row.actor_id === staffId));
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('staff and visitors use the publication HTTP journey', async () => {
  const { createApp } = await import('../src/app.ts');
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const staffPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
  });
  const publicPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
  });
  let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [staffId]);
    server = createApp({
      ...fixture.config,
      auctions: {
        staffPool,
        publicPool,
        issuer,
        clientId: fixture.config.clientId,
        getKey: fixture.config.getKey,
      },
    }).listen(0);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const headers = {
      authorization: `Bearer ${await fixture.token('staff-one', {}, { issuer })}`,
      'content-type': 'application/json',
    };
    // These cases exercise existing version-zero drafts, created at the database seam.
    async function createEmptyFixture() {
      const client = await staffPool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)`,
          [issuer],
        );
        const result = await client.query('SELECT auction_app.create_draft() AS id');
        await client.query('COMMIT');
        return result.rows[0] as { id: string };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    // A connection carrying an earlier identity must be discarded before a staff write.
    const contaminated = await staffPool.connect();
    await contaminated.query("SELECT set_config('auctionpro.subject', 'other-staff', false)");
    contaminated.release();
    assert.equal((await fetch(`${base}/staff/auctions`, { method: 'POST', headers })).status, 503);
    assert.equal(
      (await fetch(`${base}/registrations/${fixture.registrationId}`, { headers })).status,
      401,
    );
    const newDetails = {
      version: 0,
      sellerId: null,
      title: 'Synthetic first save',
      description: null,
      closesAt: null,
      collectionLocation: null,
      collectionInstructions: null,
      startsAt: null,
      timeZone: null,
      terms: null,
      buyerPremiumPercent: null,
      depositRequired: null,
      depositAmountCents: null,
      defaultOpeningBidCents: '1000',
      defaultBidIncrementCents: '100',
    };
    const withoutSeller: Partial<typeof newDetails> = { ...newDetails };
    delete withoutSeller.sellerId;
    assert.equal((await fetch(`${base}/staff/auctions`, {
      method: 'POST', headers, body: JSON.stringify(withoutSeller),
    })).status, 400);
    const firstSave = await fetch(`${base}/staff/auctions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(newDetails),
    });
    assert.equal(firstSave.status, 201);
    for (const defaults of [
      { defaultOpeningBidCents: null, defaultBidIncrementCents: null },
      { defaultOpeningBidCents: '-1', defaultBidIncrementCents: '100' },
      { defaultOpeningBidCents: '1000', defaultBidIncrementCents: '0' },
      { defaultOpeningBidCents: '9223372036854775808', defaultBidIncrementCents: '1' },
    ]) {
      assert.equal((await fetch(`${base}/staff/auctions`, { method: 'POST', headers, body: JSON.stringify({ ...newDetails, ...defaults }) })).status, 400);
    }
    const saved = (await firstSave.json()) as { id: string; version: number };
    const listed = (await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<{
      id: string;
      title: string;
      version: number;
    }>;
    assert.equal(listed.find((row) => row.id === saved.id)?.title, 'Synthetic first save');
    assert.equal(listed.find((row) => row.id === saved.id)?.version, saved.version);
    for (const body of [undefined, '{}']) {
      const response = await fetch(`${base}/staff/auctions`, { method: 'POST', headers, body });
      assert.equal(response.status, 400);
    }
    assert.equal(
      ((await (await fetch(`${base}/staff/auctions`, { headers })).json()) as unknown[]).length,
      listed.length,
    );
    const rejected = await fetch(`${base}/staff/auctions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...newDetails, startsAt: 'not-a-dateZ' }),
    });
    assert.equal(rejected.status, 400);
    const afterRejected = (await (
      await fetch(`${base}/staff/auctions`, { headers })
    ).json()) as unknown[];
    assert.equal(afterRejected.length, listed.length);
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${saved.id}`, {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ version: saved.version }),
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${saved.id}`, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ version: saved.version - 1 }),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS count FROM auction_app.publication_audit WHERE auction_id = $1',
          [saved.id],
        )
      ).rows[0].count,
      2,
    );
    const direct = await staffPool.connect();
    try {
      await direct.query('BEGIN');
      await direct.query(
        `SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)`,
        [issuer],
      );
      await assert.rejects(direct.query('SELECT auction_app.delete_draft($1, NULL)', [saved.id]), {
        code: '40001',
      });
      await direct.query('ROLLBACK');
    } finally {
      direct.release();
    }
    const linkedDraft = await createEmptyFixture();
    await admin.query(
      `INSERT INTO auction_app.registration (id, bidder_account_id, auction_id, review_status)
      SELECT $1, bidder_account_id, $2, 'pending' FROM auction_app.registration WHERE id = $3`,
      [randomUUID(), linkedDraft.id, fixture.registrationId],
    );
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${linkedDraft.id}`, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ version: 0 }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS count FROM auction_app.publication_audit WHERE auction_id = $1',
          [linkedDraft.id],
        )
      ).rows[0].count,
      0,
    );
    assert.equal((await admin.query('SELECT count(*)::int AS count FROM auction_app.registration WHERE auction_id = $1', [linkedDraft.id])).rows[0].count, 0);
    const deleteDraft = await fetch(`${base}/staff/auctions/${saved.id}`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ version: saved.version }),
    });
    assert.equal(deleteDraft.status, 200);
    assert.equal(
      (
        (await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<{ id: string }>
      ).some((row) => row.id === saved.id),
      false,
    );
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS count FROM auction_app.publication_audit WHERE auction_id = $1',
          [saved.id],
        )
      ).rows[0].count,
      0,
    );
    const { id } = await createEmptyFixture();
    assert.deepEqual(await (await fetch(`${base}/auctions`)).json(), []);
    const staffDrafts = (await (
      await fetch(`${base}/staff/auctions`, { headers })
    ).json()) as Array<{ id: string }>;
    assert.deepEqual(
      staffDrafts.find((row: { id: string }) => row.id === id),
      {
        id,
        status: 'draft',
        version: 0,
        currency: 'CAD',
        sellerId: null,
        title: null,
        description: null,
        closesAt: null,
        collectionLocation: null,
        collectionInstructions: null,
        startsAt: null,
        timeZone: null,
        terms: null,
        buyerPremiumPercent: null,
        depositRequired: null,
        depositAmountCents: null,
        defaultOpeningBidCents: null,
        defaultBidIncrementCents: null,
        softCloseWindowSeconds: null,
        softCloseDurationSeconds: null,
        softCloseCap: null,
        closingType: null,
        closingScope: null,
      },
    );

    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/publish`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ version: 0 }),
        })
      ).status,
      400,
    );
    const incomplete = await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ version: 0, title: 'Only title' }),
    });
    assert.equal(incomplete.status, 400);
    assert.equal(
      ((await incomplete.json()) as { code: string }).code,
      'invalid_publication_details',
    );
    const untouched = (
      (await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<{
        id: string;
        version: number;
        title: string | null;
      }>
    ).find((row: { id: string }) => row.id === id);
    assert.ok(untouched);
    assert.equal(untouched.version, 0);
    assert.equal(untouched.title, null);
    const emptyDetails = {
      version: 0,
      sellerId: null,
      description: null,
      closesAt: null,
      collectionLocation: null,
      collectionInstructions: null,
      title: null,
      startsAt: null,
      timeZone: null,
      terms: null,
      buyerPremiumPercent: null,
      depositRequired: null,
      depositAmountCents: null,
      defaultOpeningBidCents: '1000',
      defaultBidIncrementCents: '100',
    };
    for (const body of [
      { ...emptyDetails, extra: 'ignored?' },
      { ...emptyDetails, depositRequired: 'false' },
      { ...emptyDetails, version: 2147483648 },
      { ...emptyDetails, startsAt: '2099-01-01T12:00:00' },
      { ...emptyDetails, closesAt: '2099-01-02T12:00:00' },
      { ...emptyDetails, startsAt: '2099-01-02T12:00:00Z', closesAt: '2099-01-01T12:00:00Z' },
      { ...emptyDetails, buyerPremiumPercent: '10.12345' },
      { ...emptyDetails, depositAmountCents: '9223372036854775808' },
    ]) {
      const response = await fetch(`${base}/staff/auctions/${id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 400);
    }
    const failedAudit = await admin.query(
      "SELECT count(*)::int AS count FROM auction_app.publication_audit WHERE auction_id = $1 AND action = 'edited'",
      [id],
    );
    assert.equal(failedAudit.rows[0].count, 0);
    const another = await createEmptyFixture();
    const largeSave = await fetch(`${base}/staff/auctions/${another.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ...emptyDetails, depositAmountCents: '9223372036854775807' }),
    });
    assert.equal(largeSave.status, 200);
    const largeList = (await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<{
      id: string;
      depositAmountCents: string | null;
    }>;
    assert.equal(
      largeList.find((row) => row.id === another.id)?.depositAmountCents,
      '9223372036854775807',
    );
    const sellerId = (await admin.query("INSERT INTO auction_app.seller (name) VALUES ('Synthetic seller') RETURNING id")).rows[0].id;
    const save = await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        version: 0,
        sellerId,
        title: 'Synthetic auction',
        description: 'Collection description',
        closesAt: '2099-01-02T12:00:00Z',
        collectionLocation: 'Hall',
        collectionInstructions: 'Monday pickup',
        startsAt: '2099-01-01T12:00:00Z',
        timeZone: 'America/Edmonton',
        terms: 'Synthetic terms',
        buyerPremiumPercent: '10',
        depositRequired: false,
        depositAmountCents: null,
        defaultOpeningBidCents: '1000',
        defaultBidIncrementCents: '100',
      }),
    });
    assert.equal(save.status, 200);
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...withoutSeller, version: 1 }),
    })).status, 400);
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/publish`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ version: 0 }),
        })
      ).status,
      409,
    );
    const publish = await fetch(`${base}/staff/auctions/${id}/publish`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ version: 1 }),
    });
    assert.equal(publish.status, 200);
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}`, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ version: 2 }),
        })
      ).status,
      409,
    );
    const auctions = (await (await fetch(`${base}/auctions`)).json()) as Array<{
      title: string;
      description: string;
      closesAt: string;
      collectionLocation: string;
      collectionInstructions: string;
    }>;
    assert.equal(auctions[0].title, 'Synthetic auction');
    assert.equal(auctions[0].description, 'Collection description');
    assert.equal(auctions[0].closesAt, '2099-01-02T12:00:00.000Z');
    assert.equal(auctions[0].collectionLocation, 'Hall');
    assert.equal(auctions[0].collectionInstructions, 'Monday pickup');
    const edited = await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        version: 2,
        sellerId,
        title: 'Changed',
        description: 'Updated description',
        closesAt: '2099-01-03T12:00:00Z',
        collectionLocation: 'Updated hall',
        collectionInstructions: 'Tuesday pickup',
        startsAt: '2020-02-01T12:00:00Z',
        timeZone: 'America/Toronto',
        terms: 'Updated terms',
        buyerPremiumPercent: '15',
        depositRequired: true,
        depositAmountCents: '5000',
        defaultOpeningBidCents: '1000',
        defaultBidIncrementCents: '100',
      }),
    });
    assert.equal(edited.status, 200);
    const updated = (await (await fetch(`${base}/auctions/${id}`)).json()) as {
      title: string;
      timeZone: string;
      terms: string;
      buyerPremiumPercent: string;
      depositRequired: boolean;
      depositAmountCents: string;
      termsVersion: number;
      startsAt: string;
    };
    assert.deepEqual(Object.keys(updated).sort(), [
      'buyerPremiumPercent',
      'closesAt',
      'collectionInstructions',
      'collectionLocation',
      'currency',
      'depositAmountCents',
      'depositRequired',
      'description',
      'id',
      'publishedAt',
      'startsAt',
      'terms',
      'termsVersion',
      'timeZone',
      'title',
    ]);
    assert.equal(updated.title, 'Changed');
    assert.equal(
      (updated as unknown as Record<string, unknown>).description,
      'Updated description',
    );
    assert.equal(
      (updated as unknown as Record<string, unknown>).collectionLocation,
      'Updated hall',
    );
    assert.equal(updated.timeZone, 'America/Toronto');
    assert.equal(updated.terms, 'Updated terms');
    assert.equal(updated.buyerPremiumPercent, '15.0000');
    assert.equal(updated.depositRequired, true);
    assert.equal(updated.depositAmountCents, '5000');
    assert.equal(updated.termsVersion, 2);
    assert.equal(updated.startsAt, '2020-02-01T12:00:00.000Z');
    const audit = await admin.query(
      'SELECT previous_terms, previous_terms_version FROM auction_app.publication_audit WHERE auction_id = $1 AND previous_terms IS NOT NULL',
      [id],
    );
    assert.deepEqual(audit.rows, [
      { previous_terms: 'Synthetic terms', previous_terms_version: 1 },
    ]);
    const stale = await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        ...emptyDetails,
        version: 2,
        title: 'Stale',
        startsAt: null,
        timeZone: null,
        terms: null,
        buyerPremiumPercent: null,
        depositRequired: null,
        depositAmountCents: null,
        defaultOpeningBidCents: '1000',
        defaultBidIncrementCents: '100',
      }),
    });
    assert.equal(stale.status, 409);
    const invalid = await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ version: 3, title: '' }),
    });
    assert.equal(invalid.status, 400);
    assert.equal(
      ((await (await fetch(`${base}/auctions/${id}`)).json()) as { title: string }).title,
      'Changed',
    );
    assert.equal(
      (
        await fetch(`${base}/staff/auctions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${await fixture.token()}` },
        })
      ).status,
      401,
    );
    await admin.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [staffId]);
    assert.equal(
      (await fetch(`${base}/staff/auctions`, { method: 'POST', headers, body: JSON.stringify(newDetails) })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}`, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ version: 3 }),
        })
      ).status,
      403,
    );
  } finally {
    server?.close();
    await staffPool.end();
    await publicPool.end();
    await admin.end();
    await fixture.close();
  }
});

test('publication runtime accepts only restricted staff and public database roles', async () => {
  const { readConfig } = await import('../src/config.ts');
  const { createRuntime } = await import('../src/runtime.ts');
  const fixture = await createFixture();
  const config = readConfig({
    DATABASE_URL: fixture.databaseUrl,
    COGNITO_ISSUER: fixture.config.issuer,
    COGNITO_CLIENT_ID: fixture.config.clientId,
    TRUSTED_HOSTS: '127.0.0.1',
    STAFF_DATABASE_URL: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
    PUBLIC_DATABASE_URL: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
    STAFF_COGNITO_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff',
    STAFF_COGNITO_CLIENT_ID: 'staff-client',
  });
  try {
    const runtime = await createRuntime(config, async () => Response.json({ keys: [fixture.jwk] }));
    await runtime.close();
    await assert.rejects(
      createRuntime({
        ...config,
        auctions: { ...config.auctions!, staffDatabaseUrl: fixture.adminDatabaseUrl },
      }),
      /unsafe publication/,
    );
    const admin = await fixture.adminConnection();
    try {
      await admin.query('GRANT UPDATE ON auction_app.auction TO staff_runtime');
      await assert.rejects(createRuntime(config), /unsafe publication/);
    } finally {
      await admin.query('REVOKE UPDATE ON auction_app.auction FROM staff_runtime');
      await admin.end();
    }
  } finally {
    await fixture.close();
  }
});

test('publication waits for an edit and rejects the stale version', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const staffId = randomUUID();
  const first = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const second = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [staffId]);
    await first.connect();
    await second.connect();
    for (const client of [first, second]) {
      await client.query('SET ROLE staff_runtime');
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('auctionpro.provider', 'cognito', true), set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'staff-one', true)`,
        [issuer],
      );
    }
    const draft = (await first.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
    await first.query('COMMIT');
    await first.query('BEGIN');
    await first.query(
      `SELECT set_config('auctionpro.provider', 'cognito', true), set_config('auctionpro.pool', $1, true), set_config('auctionpro.subject', 'staff-one', true)`,
      [issuer],
    );
    await first.query('SELECT auction_app.save_draft($1, 0, $2::jsonb)', [
      draft,
      JSON.stringify({ title: 'In progress' }),
    ]);
    const pid = (await second.query('SELECT pg_catalog.pg_backend_pid() AS pid')).rows[0].pid;
    const pending = second.query('SELECT auction_app.publish_draft($1, 0)', [draft]).then(
      () => null,
      (e) => e as { code: string },
    );
    let blocked = false;
    for (let i = 0; i < 100; i++) {
      const result = await admin.query(
        'SELECT cardinality(pg_catalog.pg_blocking_pids($1)) > 0 AS blocked',
        [pid],
      );
      if (result.rows[0].blocked) {
        blocked = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(blocked, true);
    await first.query('COMMIT');
    assert.equal((await pending)?.code, '40001');
    await second.query('ROLLBACK');
    const row = await admin.query('SELECT status, version FROM auction_app.auction WHERE id=$1', [
      draft,
    ]);
    assert.deepEqual(row.rows, [{ status: 'draft', version: 1 }]);
  } finally {
    await first.end();
    await second.end();
    await admin.end();
    await fixture.close();
  }
});

test('publication roles cannot directly change auctions or audit history', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  try {
    const result = await admin.query(`SELECT
      pg_catalog.has_table_privilege('staff_runtime', 'auction_app.auction', 'UPDATE') AS staff_update,
      pg_catalog.has_table_privilege('staff_runtime', 'auction_app.publication_audit', 'INSERT') AS staff_audit_insert,
      pg_catalog.has_table_privilege('staff_runtime', 'auction_app.publication_audit', 'UPDATE') AS staff_audit_update,
      pg_catalog.has_table_privilege('staff_runtime', 'auction_app.publication_audit', 'DELETE') AS staff_audit_delete,
      pg_catalog.has_table_privilege('public_read', 'auction_app.auction', 'UPDATE') AS public_update,
      pg_catalog.has_function_privilege('public_read', 'auction_app.create_draft()', 'EXECUTE') AS public_create,
      pg_catalog.has_function_privilege('public_read', 'auction_app.delete_draft(uuid,integer)', 'EXECUTE') AS public_delete,
      pg_catalog.has_function_privilege('staff_runtime', 'auction_app.lock_staff_actor()', 'EXECUTE') AS staff_internal,
      pg_catalog.has_function_privilege('staff_runtime', 'auction_app.validate_publication_details(auction_app.auction)', 'EXECUTE') AS staff_validate,
      pg_catalog.has_function_privilege('public_read', 'auction_app.validate_publication_details(auction_app.auction)', 'EXECUTE') AS public_validate`);
    assert.deepEqual(result.rows[0], {
      staff_update: false,
      staff_audit_insert: false,
      staff_audit_update: false,
      staff_audit_delete: false,
      public_update: false,
      public_create: false,
      public_delete: false,
      staff_internal: false,
      staff_validate: false,
      public_validate: false,
    });
  } finally {
    await admin.end();
    await fixture.close();
  }
});

test('a draft deletion waiting for publication cannot remove the published auction or its audit', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const first = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const second = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id,is_active) VALUES ($1,true)', [staffId]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1,$2,$3,$4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account VALUES ($1)', [staffId]);
    const sellerId = (await admin.query("INSERT INTO auction_app.seller (name) VALUES ('Synthetic seller') RETURNING id")).rows[0].id;
    await Promise.all([first.connect(), second.connect()]);
    for (const client of [first, second]) {
      await client.query('SET ROLE staff_runtime');
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)`,
        [issuer],
      );
    }
    const id = (await first.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
    const details = {
      sellerId,
      title: 'Synthetic',
      startsAt: '2099-01-01T12:00:00Z',
      timeZone: 'America/Edmonton',
      terms: 'Terms',
      buyerPremiumPercent: '10',
      depositRequired: false,
      depositAmountCents: null,
    };
    await first.query('SELECT auction_app.save_draft($1,0,$2::jsonb)', [
      id,
      JSON.stringify(details),
    ]);
    await first.query('COMMIT');
    await first.query('BEGIN');
    await first.query(
      `SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)`,
      [issuer],
    );
    await first.query('SELECT auction_app.publish_draft($1,1)', [id]);
    const pid = (await second.query('SELECT pg_catalog.pg_backend_pid() AS pid')).rows[0].pid;
    const pending = second.query('SELECT auction_app.delete_draft($1,1)', [id]).then(
      () => null,
      (error: { code: string }) => error,
    );
    let blocked = false;
    for (let i = 0; i < 100; i++) {
      if (
        (
          await admin.query('SELECT cardinality(pg_catalog.pg_blocking_pids($1)) > 0 AS blocked', [
            pid,
          ])
        ).rows[0].blocked
      ) {
        blocked = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(blocked, true);
    await first.query('COMMIT');
    assert.equal((await pending)?.code, '40001');
    await second.query('ROLLBACK');
    assert.equal(
      (await admin.query('SELECT status FROM auction_app.auction WHERE id=$1', [id])).rows[0]
        .status,
      'published',
    );
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS count FROM auction_app.publication_audit WHERE auction_id=$1',
          [id],
        )
      ).rows[0].count,
      4,
    );
  } finally {
    await first.end();
    await second.end();
    await admin.end();
    await fixture.close();
  }
});

test('draft saves reject ambiguous timestamps and silently rounded premiums', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id,is_active) VALUES ($1,true)', [staffId]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1,$2,$3,$4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account VALUES ($1)', [staffId]);
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    for (const data of [{ startsAt: '2099-01-01T12:00:00' }, { buyerPremiumPercent: '10.12345' }]) {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)`,
        [issuer],
      );
      const id = (await client.query('SELECT auction_app.create_draft() id')).rows[0].id;
      await assert.rejects(
        client.query('SELECT auction_app.save_draft($1,0,$2::jsonb)', [id, JSON.stringify(data)]),
        (error: { code: string }) => error.code === '22023',
      );
      await client.query('ROLLBACK');
    }
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('publication rolls back if the audit record cannot be written', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id,is_active) VALUES ($1,true)', [staffId]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1,$2,$3,$4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account VALUES ($1)', [staffId]);
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)`,
      [issuer],
    );
    const id = (await client.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
    await client.query('SELECT auction_app.save_draft($1,0,$2::jsonb)', [
      id,
      JSON.stringify({
        title: 'Test',
        terms: 'Terms',
        startsAt: '2099-01-01T12:00:00Z',
        timeZone: 'America/Edmonton',
        buyerPremiumPercent: '10',
        depositRequired: false,
      }),
    ]);
    await client.query('COMMIT');
    await admin.query('DROP POLICY audit_owner_insert ON auction_app.publication_audit');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)`,
      [issuer],
    );
    await assert.rejects(client.query('SELECT auction_app.publish_draft($1,1)', [id]));
    await client.query('ROLLBACK');
    assert.equal(
      (await admin.query('SELECT status FROM auction_app.auction WHERE id=$1', [id])).rows[0]
        .status,
      'draft',
    );
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('a staff write waiting on suspension is denied after suspension commits', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id,is_active) VALUES ($1,true)', [staffId]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1,$2,$3,$4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account VALUES ($1)', [staffId]);
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider','cognito',true),set_config('auctionpro.pool',$1,true),set_config('auctionpro.subject','staff-one',true)`,
      [issuer],
    );
    await admin.query('BEGIN');
    await admin.query('UPDATE auction_app.account SET is_active=false WHERE id=$1', [staffId]);
    const pid = (await client.query('SELECT pg_catalog.pg_backend_pid() AS pid')).rows[0].pid;
    const pending = client.query('SELECT auction_app.create_draft()').then(
      () => null,
      (e) => e as { code: string },
    );
    let blocked = false;
    for (let i = 0; i < 100; i++) {
      const result = await admin.query(
        'SELECT cardinality(pg_catalog.pg_blocking_pids($1))>0 AS blocked',
        [pid],
      );
      if (result.rows[0].blocked) {
        blocked = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(blocked, true);
    await admin.query('COMMIT');
    assert.equal((await pending)?.code, '42501');
    await client.query('ROLLBACK');
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('publication checks the start time after waiting for the auction lock', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  try {
    await admin.query('INSERT INTO auction_app.account (id,is_active) VALUES ($1,true)', [staffId]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1,$2,$3,$4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account VALUES ($1)', [staffId]);
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider','cognito',true),set_config('auctionpro.pool',$1,true),set_config('auctionpro.subject','staff-one',true)`,
      [issuer],
    );
    const id = (await client.query('SELECT auction_app.create_draft() id')).rows[0].id;
    await client.query('SELECT auction_app.save_draft($1,0,$2::jsonb)', [
      id,
      JSON.stringify({
        title: 'Test',
        terms: 'Terms',
        startsAt: new Date(Date.now() + 1500).toISOString(),
        timeZone: 'America/Edmonton',
        buyerPremiumPercent: '10',
        depositRequired: false,
      }),
    ]);
    await client.query('COMMIT');
    await admin.query('BEGIN');
    await admin.query('SELECT id FROM auction_app.auction WHERE id=$1 FOR UPDATE', [id]);
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('auctionpro.provider','cognito',true),set_config('auctionpro.pool',$1,true),set_config('auctionpro.subject','staff-one',true)`,
      [issuer],
    );
    const pid = (await client.query('SELECT pg_catalog.pg_backend_pid() AS pid')).rows[0].pid;
    const pending = client.query('SELECT auction_app.publish_draft($1,1)', [id]).then(
      () => null,
      (e) => e as { code: string },
    );
    let blocked = false;
    for (let i = 0; i < 100; i++) {
      const q = await admin.query(
        'SELECT cardinality(pg_catalog.pg_blocking_pids($1))>0 AS blocked',
        [pid],
      );
      if (q.rows[0].blocked) {
        blocked = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(blocked, true);
    await new Promise((resolve) => setTimeout(resolve, 1600));
    await admin.query('COMMIT');
    assert.equal((await pending)?.code, '22023');
    await client.query('ROLLBACK');
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('publication and published edits reject the same invalid required details atomically', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  const valid = {
    title: 'Synthetic',
    startsAt: '2099-01-01T12:00:00Z',
    timeZone: 'America/Edmonton',
    terms: 'Terms',
    buyerPremiumPercent: '10',
    depositRequired: false,
  };
  const invalid = [
    { timeZone: 'Not/A_Zone' },
    { buyerPremiumPercent: '101' },
    { depositRequired: true, depositAmountCents: null },
    { terms: '   ' },
  ];
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1,$2,$3,$4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [staffId]);
    const sellerId = (await admin.query("INSERT INTO auction_app.seller (name) VALUES ('Synthetic seller') RETURNING id")).rows[0].id;
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)",
      [issuer],
    );
    for (const variation of invalid) {
      const id = (await client.query('SELECT auction_app.create_draft() AS id')).rows[0].id;
      await client.query('SELECT auction_app.save_draft($1,0,$2::jsonb)', [
        id,
        JSON.stringify({ ...valid, ...variation, sellerId }),
      ]);
      await client.query('SAVEPOINT invalid_publication');
      await assert.rejects(client.query('SELECT auction_app.publish_draft($1,1)', [id]), {
        code: '22023',
      });
      await client.query('ROLLBACK TO SAVEPOINT invalid_publication');
      await client.query('SELECT auction_app.save_draft($1,1,$2::jsonb)', [
        id,
        JSON.stringify(valid),
      ]);
      await client.query('SELECT auction_app.publish_draft($1,2)', [id]);
      await client.query('SAVEPOINT invalid_edit');
      await assert.rejects(
        client.query('SELECT auction_app.save_draft($1,3,$2::jsonb)', [
          id,
          JSON.stringify({ ...valid, ...variation }),
        ]),
        { code: '22023' },
      );
      await client.query('ROLLBACK TO SAVEPOINT invalid_edit');
      const row = await client.query(
        'SELECT status, version, title FROM auction_app.auction WHERE id=$1',
        [id],
      );
      assert.deepEqual(row.rows, [{ status: 'published', version: 3, title: valid.title }]);
    }
    await client.query('COMMIT');
    const audit = await admin.query(
      'SELECT action, count(*)::int AS count FROM auction_app.publication_audit GROUP BY action ORDER BY action',
    );
    assert.deepEqual(audit.rows, [
      { action: 'created', count: 4 },
      { action: 'edited', count: 8 },
      { action: 'published', count: 4 },
      { action: 'seller_changed', count: 4 },
    ]);
  } finally {
    await client.end();
    await admin.end();
    await fixture.close();
  }
});

test('shared publication validation upgrades existing auctions without changing access or data', async () => {
  const { readFile } = await import('node:fs/promises');
  const { migrate } = await import('../src/db/migrate.ts');
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const owner = await fixture.ownerConnection();
  const migrator = await fixture.migratorConnection();
  try {
    const previousSave = await readFile(
      new URL('../migrations/005_auction_details.sql', import.meta.url),
      'utf8',
    );
    const previousPublication = await readFile(
      new URL('../migrations/003_publication.sql', import.meta.url),
      'utf8',
    );
    const save = previousSave.match(
      /CREATE OR REPLACE FUNCTION auction_app\.save_draft\([\s\S]*?END \$\$;/,
    )?.[0];
    const publish = previousPublication.match(
      /CREATE FUNCTION auction_app\.publish_draft\([\s\S]*?END \$\$;/,
    )?.[0];
    assert.ok(save);
    assert.ok(publish);
    await owner.query(save);
    await owner.query(publish.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'));
    await owner.query(
      'DROP FUNCTION auction_app.validate_publication_details(auction_app.auction)',
    );
    await owner.query(
      "DELETE FROM auction_migrations.history WHERE name = '013_shared_publication_validation.sql'",
    );
    const before = await admin.query(
      'SELECT id, status, version FROM auction_app.auction ORDER BY id',
    );
    await migrate(migrator);
    await migrate(migrator);
    assert.deepEqual(
      (await admin.query('SELECT id, status, version FROM auction_app.auction ORDER BY id')).rows,
      before.rows,
    );
    const result = await admin.query(`SELECT
      pg_catalog.has_function_privilege('staff_runtime', 'auction_app.save_draft(uuid,integer,jsonb)', 'EXECUTE') AS staff_save,
      pg_catalog.has_function_privilege('staff_runtime', 'auction_app.publish_draft(uuid,integer)', 'EXECUTE') AS staff_publish,
      pg_catalog.has_function_privilege('public_read', 'auction_app.publish_draft(uuid,integer)', 'EXECUTE') AS public_publish,
      pg_catalog.has_function_privilege('staff_runtime', 'auction_app.validate_publication_details(auction_app.auction)', 'EXECUTE') AS staff_validate`);
    assert.deepEqual(result.rows[0], {
      staff_save: true,
      staff_publish: true,
      public_publish: false,
      staff_validate: false,
    });
  } finally {
    await migrator.end();
    await owner.end();
    await admin.end();
    await fixture.close();
  }
});

test('upgrading a synthetic publication database preserves existing auctions and audit', async () => {
  const { readFile } = await import('node:fs/promises');
  const { migrate } = await import('../src/db/migrate.ts');
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const owner = await fixture.ownerConnection();
  const migrator = await fixture.migratorConnection();
  const client = new pg.Client({ connectionString: fixture.adminDatabaseUrl });
  const staffId = randomUUID();
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff';
  try {
    // Reconstruct the immediately preceding schema; the real migrator applies 004 below.
    const prior = await readFile(
      new URL('../migrations/003_publication.sql', import.meta.url),
      'utf8',
    );
    const originalSave = prior.match(
      /CREATE FUNCTION auction_app\.save_draft\([\s\S]*?END \$\$;/,
    )?.[0];
    assert.ok(originalSave);
    const previousPublication = await readFile(new URL('../migrations/013_shared_publication_validation.sql', import.meta.url), 'utf8');
    const oldPublish = previousPublication.match(/CREATE OR REPLACE FUNCTION auction_app\.publish_draft\([\s\S]*?END \$\$;/)?.[0];
    assert.ok(oldPublish);
    await owner.query(oldPublish);
    await owner.query(
      'ALTER TABLE auction_app.publication_audit DROP COLUMN previous_terms, DROP COLUMN previous_terms_version',
    );
    await owner.query(originalSave.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'));
    await owner.query(
      "DELETE FROM auction_migrations.history WHERE name = '004_edit_published_auction.sql'",
    );
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1,$2,$3,$4)', [
      'cognito',
      issuer,
      'staff-one',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [staffId]);
    await client.connect();
    await client.query('SET ROLE staff_runtime');
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)",
      [issuer],
    );
    const draft = (await client.query('SELECT auction_app.create_draft() id')).rows[0].id;
    const published = (await client.query('SELECT auction_app.create_draft() id')).rows[0].id;
    const details = {
      title: 'Before upgrade',
      startsAt: '2099-01-01T12:00:00Z',
      timeZone: 'America/Edmonton',
      terms: 'Original',
      buyerPremiumPercent: '10',
      depositRequired: false,
    };
    await client.query('SELECT auction_app.save_draft($1,0,$2::jsonb)', [
      published,
      JSON.stringify(details),
    ]);
    await client.query('SELECT auction_app.publish_draft($1,1)', [published]);
    await client.query('COMMIT');
    const before = await admin.query(
      'SELECT id,status,version,title,terms,terms_version FROM auction_app.auction WHERE id = ANY($1::uuid[]) ORDER BY id',
      [[draft, published]],
    );
    const auditBefore = await admin.query(
      'SELECT auction_id,actor_id,action FROM auction_app.publication_audit ORDER BY occurred_at,id',
    );
    await migrate(migrator);
    await migrate(migrator);
    const boundary = await admin.query(`SELECT
      c.relrowsecurity AND c.relforcerowsecurity AS forced_rls,
      pg_catalog.pg_get_userbyid(p.proowner) = 'auction_owner' AS owner_ok,
      p.prosecdef AS security_definer,
      pg_catalog.has_function_privilege('staff_runtime', p.oid, 'EXECUTE') AS staff_execute,
      pg_catalog.has_function_privilege('public_read', p.oid, 'EXECUTE') AS public_execute,
      pg_catalog.has_table_privilege('staff_runtime', c.oid, 'UPDATE') AS staff_update
      FROM pg_catalog.pg_class c CROSS JOIN pg_catalog.pg_proc p
      WHERE c.oid = 'auction_app.auction'::regclass
        AND p.oid = 'auction_app.save_draft(uuid,integer,jsonb)'::regprocedure`);
    assert.deepEqual(boundary.rows, [
      {
        forced_rls: true,
        owner_ok: true,
        security_definer: true,
        staff_execute: true,
        public_execute: false,
        staff_update: false,
      },
    ]);
    await client.query('RESET ROLE');
    await client.query('SET ROLE public_read');
    assert.deepEqual(
      (
        await client.query('SELECT id FROM auction_app.auction WHERE id = ANY($1::uuid[])', [
          [draft, published],
        ])
      ).rows,
      [{ id: published }],
    );
    await client.query('RESET ROLE');
    await client.query('SET ROLE staff_runtime');
    assert.deepEqual(
      (
        await admin.query(
          'SELECT id,status,version,title,terms,terms_version FROM auction_app.auction WHERE id = ANY($1::uuid[]) ORDER BY id',
          [[draft, published]],
        )
      ).rows,
      before.rows,
    );
    assert.deepEqual(
      (
        await admin.query(
          'SELECT auction_id,actor_id,action FROM auction_app.publication_audit ORDER BY occurred_at,id',
        )
      ).rows,
      auditBefore.rows,
    );
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('auctionpro.provider','cognito',true), set_config('auctionpro.pool',$1,true), set_config('auctionpro.subject','staff-one',true)",
      [issuer],
    );
    await client.query('SELECT auction_app.save_draft($1,2,$2::jsonb)', [
      published,
      JSON.stringify({ ...details, terms: 'After upgrade' }),
    ]);
    await client.query('COMMIT');
    assert.deepEqual(
      (
        await admin.query(
          'SELECT previous_terms, previous_terms_version FROM auction_app.publication_audit WHERE auction_id=$1 AND previous_terms IS NOT NULL',
          [published],
        )
      ).rows,
      [{ previous_terms: 'Original', previous_terms_version: 1 }],
    );
  } finally {
    await client.end();
    await migrator.end();
    await owner.end();
    await admin.end();
    await fixture.close();
  }
});
