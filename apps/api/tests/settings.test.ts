import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createFixture } from './support.ts';
import { createApp } from '../src/app.ts';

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
    };
    assert.equal(initialSettings.defaultBuyerPremiumPercent, '');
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
