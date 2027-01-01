import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createFixture } from './support.ts';
import { createApp } from '../src/app.ts';
import { migrate } from '../src/db/migrate.ts';

test('initial currency migration preserves existing auctions and installs restricted creation', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const migrator = await fixture.migratorConnection();
  const auction = randomUUID();
  try {
    await admin.query("INSERT INTO auction_app.auction (id, currency) VALUES ($1, 'USD')", [auction]);
    await admin.query(`DROP FUNCTION auction_app.create_draft_with_currency(text);
      DELETE FROM auction_migrations.history WHERE name = '027_auction_initial_currency.sql'`);
    await migrate(migrator);
    assert.equal((await admin.query('SELECT currency FROM auction_app.auction WHERE id = $1', [auction])).rows[0].currency, 'USD');
    assert.equal((await admin.query("SELECT has_function_privilege('public_read', 'auction_app.create_draft_with_currency(text)', 'EXECUTE') AS allowed")).rows[0].allowed, false);
  } finally {
    await migrator.end(); await admin.end(); await fixture.close();
  }
});

test('closing default migration preserves existing business settings', async () => {
  const fixture = await createFixture();
  const admin = await fixture.adminConnection();
  const migrator = await fixture.migratorConnection();
  try {
    await admin.query("UPDATE auction_app.auctioneer_settings SET business_name = 'Synthetic business'");
    await admin.query(`ALTER TABLE auction_app.auctioneer_settings DROP COLUMN default_closing_type;
      DELETE FROM auction_migrations.history WHERE name = '025_closing_type_default.sql'`);
    await migrate(migrator);
    assert.deepEqual((await admin.query('SELECT business_name, default_closing_type FROM auction_app.auctioneer_settings')).rows,
      [{ business_name: 'Synthetic business', default_closing_type: 'soft' }]);
  } finally {
    await migrator.end(); await admin.end(); await fixture.close();
  }
});

test('active staff can save and retrieve auctioneer settings', async () => {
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
      'settings-staff',
      staffId,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account VALUES ($1)', [staffId]);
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
    const url = `http://127.0.0.1:${address.port}/staff/settings`;
    const headers = {
      authorization: `Bearer ${await fixture.token('settings-staff', {}, { issuer })}`,
      'content-type': 'application/json',
    };
    const initial = await fetch(url, { headers });
    assert.equal(initial.status, 200);
    const initialSettings = (await initial.json()) as {
      defaultBuyerPremiumPercent: string;
      registrationInstructions: string;
      defaultClosingType: string;
    };
    assert.equal(initialSettings.defaultBuyerPremiumPercent, '');
    assert.equal(initialSettings.defaultClosingType, 'soft');
    assert.equal(initialSettings.registrationInstructions, '');
    const settings = {
      businessName: 'Synthetic Auction Co.',
      tagline: 'A synthetic tagline',
      legalName: 'Synthetic Ltd.',
      email: 'auctioneer@example.com',
      phone: '555-0100',
      website: 'https://example.com',
      address: 'Synthetic address',
      pickup: 'By appointment',
      timezone: 'America/Edmonton',
      currency: 'CAD',
      defaultBuyerPremiumPercent: '12.5',
      defaultTerms: 'Synthetic terms',
      defaultDepositRequired: 'yes',
      defaultDepositAmountCents: '5000',
      defaultBidIncrementCents: '100',
      defaultSoftCloseWindowSeconds: '120',
      defaultSoftCloseDurationSeconds: '180',
      defaultSoftCloseCap: '3',
      defaultClosingType: 'hard',
      defaultCollectionLocation: 'Synthetic warehouse',
      registrationInstructions: 'Please provide a contact number.',
      siteHeaderColor: '#34473a',
      siteAccentColor: '#a65d40',
      siteBackgroundColor: '#fafaf6',
      siteAnnouncement: 'Welcome',
      catalogueSort: 'title',
      homeHeading: 'Synthetic auctions',
      homeIntro: 'Browse our catalogue.',
      heroImage:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      heroAlt: 'Synthetic image',
      about: 'Synthetic business.',
      footerMessage: 'Thank you.',
      helpUrl: 'https://example.com/help',
      termsUrl: 'https://example.com/terms',
      privacyUrl: 'https://example.com/privacy',
      instagramUrl: 'https://example.com/instagram',
      facebookUrl: 'https://example.com/facebook',
    };
    const response = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) });
    assert.equal(response.status, 200);
    assert.deepEqual(await (await fetch(url, { headers })).json(), settings);
    const auctionsUrl = `http://127.0.0.1:${address.port}/staff/auctions`;
    const draftDetails = {
      version: 0, sellerId: null, title: null, description: null, closesAt: null,
      collectionLocation: null, collectionInstructions: null, startsAt: null,
      timeZone: null, terms: null, buyerPremiumPercent: null,
      depositRequired: null, depositAmountCents: null,
      defaultOpeningBidCents: '1000', defaultBidIncrementCents: '100',
    };
    const originalAuction = (await (
      await fetch(auctionsUrl, { method: 'POST', headers, body: JSON.stringify(draftDetails) })
    ).json()) as { id: string };
    const chosenCurrencyResponse = await fetch(auctionsUrl, {
      method: 'POST', headers, body: JSON.stringify({ ...draftDetails, currency: 'USD' }),
    });
    assert.equal(chosenCurrencyResponse.status, 201);
    const chosenCurrencyAuction = await chosenCurrencyResponse.json() as { id: string };
    assert.equal((await fetch(auctionsUrl, {
      method: 'POST', headers, body: JSON.stringify({ ...draftDetails, currency: 'JPY' }),
    })).status, 400);
    assert.equal((await admin.query("SELECT actor_id FROM auction_app.publication_audit WHERE auction_id = $1 AND action = 'created'", [chosenCurrencyAuction.id])).rows[0].actor_id, staffId);
    const countBeforeFailedAudit = (await admin.query('SELECT count(*) AS count FROM auction_app.auction')).rows[0].count;
    await admin.query("ALTER TABLE auction_app.publication_audit ADD CONSTRAINT reject_currency_creation CHECK (action <> 'created') NOT VALID");
    assert.equal((await fetch(auctionsUrl, {
      method: 'POST', headers, body: JSON.stringify({ ...draftDetails, currency: 'USD' }),
    })).status, 400);
    assert.equal((await admin.query('SELECT count(*) AS count FROM auction_app.auction')).rows[0].count, countBeforeFailedAudit);
    await admin.query('ALTER TABLE auction_app.publication_audit DROP CONSTRAINT reject_currency_creation');
    const reportedSettings = {
      email: '',
      phone: '',
      pickup: '',
      address: '',
      tagline: '',
      website: '',
      timezone: 'America/Edmonton',
      legalName: '',
      businessName: 'Northfield Auction Co.',
      defaultTerms: '',
      defaultSoftCloseCap: '',
      defaultClosingType: 'soft',
      defaultDepositRequired: '',
      defaultBidIncrementCents: '',
      defaultCollectionLocation: '',
      defaultDepositAmountCents: '',
      defaultBuyerPremiumPercent: '',
      defaultSoftCloseWindowSeconds: '',
      defaultSoftCloseDurationSeconds: '',
      currency: 'CDF',
      registrationInstructions: '',
      siteHeaderColor: '#34473a',
      siteAccentColor: '#a65d40',
      siteBackgroundColor: '#fafaf6',
      siteAnnouncement: '',
      catalogueSort: 'lot_number',
      homeHeading: '',
      homeIntro: '',
      heroImage: '',
      heroAlt: '',
      about: '',
      footerMessage: '',
      helpUrl: '',
      termsUrl: '',
      privacyUrl: '',
      instagramUrl: '',
      facebookUrl: '',
    };
    const reportedResponse = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(reportedSettings),
    });
    assert.equal(reportedResponse.status, 200);
    assert.deepEqual(await reportedResponse.json(), reportedSettings);
    const newAuction = (await (await fetch(auctionsUrl, { method: 'POST', headers, body: JSON.stringify(draftDetails) })).json()) as {
      id: string;
    };
    const auctions = (await (await fetch(auctionsUrl, { headers })).json()) as {
      id: string;
      currency: string;
    }[];
    assert.equal(auctions.find((item) => item.id === originalAuction.id)?.currency, 'CAD');
    assert.equal(auctions.find((item) => item.id === newAuction.id)?.currency, 'CDF');
    assert.equal(auctions.find((item) => item.id === chosenCurrencyAuction.id)?.currency, 'USD');
    assert.equal((await fetch(`${auctionsUrl}/${chosenCurrencyAuction.id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...draftDetails, version: 1, currency: 'EUR' }),
    })).status, 400);
    assert.equal((await admin.query('SELECT currency FROM auction_app.auction WHERE id = $1', [chosenCurrencyAuction.id])).rows[0].currency, 'USD');
    assert.equal((await fetch(auctionsUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...draftDetails, currency: 'USD' }),
    })).status, 401);
    const chosenCurrencyPrivileges = (await admin.query(`SELECT
      has_function_privilege('staff_runtime', 'auction_app.create_draft_with_currency(text)', 'EXECUTE') AS staff,
      has_function_privilege('public_read', 'auction_app.create_draft_with_currency(text)', 'EXECUTE') AS public,
      has_column_privilege('staff_runtime', 'auction_app.auction', 'currency', 'UPDATE') AS direct_update`)).rows[0];
    assert.deepEqual(chosenCurrencyPrivileges, { staff: true, public: false, direct_update: false });
    const sellerId = (await admin.query("INSERT INTO auction_app.seller (name) VALUES ('Synthetic seller') RETURNING id")).rows[0].id;
    const savedAuction = await fetch(`${auctionsUrl}/${newAuction.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        version: 1,
        sellerId,
        title: 'Synthetic currency auction',
        description: null,
        closesAt: null,
        collectionLocation: null,
        collectionInstructions: null,
        startsAt: '2099-01-01T00:00:00Z',
        timeZone: 'America/Edmonton',
        terms: 'Synthetic terms',
        buyerPremiumPercent: '10',
        depositRequired: true,
        depositAmountCents: '5000',
        defaultOpeningBidCents: '1000',
        defaultBidIncrementCents: '100',
      }),
    });
    assert.equal(savedAuction.status, 200);
    assert.equal(
      (
        await fetch(`${auctionsUrl}/${newAuction.id}/publish`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ version: 2 }),
        })
      ).status,
      200,
    );
    const published = (await (
      await fetch(`http://127.0.0.1:${address.port}/auctions/${newAuction.id}`)
    ).json()) as { currency: string; depositAmountCents: string };
    assert.equal(published.currency, 'CDF');
    assert.equal(published.depositAmountCents, '5000');
    assert.equal(
      (await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) })).status,
      200,
    );
    assert.equal(
      (await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) })).status,
      200,
    );
    const invalidName = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ...settings, businessName: '' }),
    });
    assert.equal(invalidName.status, 400);
    assert.deepEqual(await invalidName.json(), { error: 'Enter an auctioneer name.' });
    const changed = {
      ...settings,
      currency: 'USD',
      defaultDepositRequired: '',
      defaultDepositAmountCents: '',
      defaultBidIncrementCents: '',
    };
    assert.equal(
      (
        await fetch(url, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...settings, currency: 'USD' }),
        })
      ).status,
      200,
    );
    assert.deepEqual(await (await fetch(url, { headers })).json(), changed);
    assert.equal(
      (await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) })).status,
      200,
    );
    assert.equal(
      (await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) })).status,
      200,
    );
    for (const invalid of [
      { currency: 'JPY' },
      { currency: 'ZZZ' },
      { defaultBuyerPremiumPercent: '101' },
      { defaultDepositAmountCents: '' },
      { defaultBidIncrementCents: '0' },
      { defaultSoftCloseDurationSeconds: '60' },
      { defaultSoftCloseCap: '0' },
      { defaultClosingType: 'unknown' },
      { siteHeaderColor: 'red' },
      { helpUrl: 'javascript:alert(1)' },
      { catalogueSort: 'unknown' },
      { heroAlt: '' },
      { heroImage: 'data:image/png;base64,YWJj' },
      {
        heroImage: `data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64')}`,
      },
    ]) {
      assert.equal(
        (
          await fetch(url, {
            method: 'PUT',
            headers,
            body: JSON.stringify({ ...settings, ...invalid }),
          })
        ).status,
        400,
      );
    }
    assert.deepEqual(await (await fetch(url, { headers })).json(), settings);
    assert.equal(
      (
        await fetch(url, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...settings, timezone: 'Invalid/Zone' }),
        })
      ).status,
      400,
    );
    assert.deepEqual(await (await fetch(url, { headers })).json(), settings);
    assert.equal((await fetch(url)).status, 401);
    const audit = await admin.query(
      'SELECT actor_id, previous_settings FROM auction_app.auctioneer_settings_audit',
    );
    assert.equal(audit.rows[0].actor_id, staffId);
    assert.ok(
      audit.rows.some(
        (row) =>
          row.previous_settings?.registration_instructions === settings.registrationInstructions,
      ),
    );
    await assert.rejects(staffPool.query('SELECT * FROM auction_app.auctioneer_settings'));
    await assert.rejects(publicPool.query('SELECT auction_app.read_auctioneer_settings()'));
    await admin.query('DROP POLICY settings_audit_insert ON auction_app.auctioneer_settings_audit');
    assert.equal(
      (
        await fetch(url, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...settings, businessName: 'Changed' }),
        })
      ).status,
      503,
    );
    assert.deepEqual(await (await fetch(url, { headers })).json(), settings);
    await admin.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [staffId]);
    assert.equal((await fetch(url, { headers })).status, 403);
    assert.equal((await fetch(auctionsUrl, { method: 'POST', headers, body: JSON.stringify({ ...draftDetails, currency: 'USD' }) })).status, 403);
    assert.equal(
      (await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) })).status,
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
