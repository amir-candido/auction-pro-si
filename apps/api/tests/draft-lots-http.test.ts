import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createApp } from '../src/app.ts';
import { createFixture } from './support.ts';

test('active staff can list lots within a saved draft over HTTP', async () => {
  const fixture = await createFixture({ seedRegistrationData: false });
  const admin = await fixture.adminConnection();
  const staffPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'staff_runtime@'),
  });
  const publicPool = new pg.Pool({
    connectionString: fixture.adminDatabaseUrl.replace('postgres@', 'public_read@'),
  });
  const actor = randomUUID();
  let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;
  try {
    await admin.query('INSERT INTO auction_app.account (id, is_active) VALUES ($1, true)', [actor]);
    await admin.query('INSERT INTO auction_app.account_identity VALUES ($1, $2, $3, $4)', [
      'cognito',
      fixture.config.issuer,
      'lot-staff',
      actor,
    ]);
    await admin.query('INSERT INTO auction_app.staff_account (account_id) VALUES ($1)', [actor]);
    server = createApp({
      ...fixture.config,
      auctions: { ...fixture.config, staffPool, publicPool },
    }).listen(0);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const headers = {
      authorization: `Bearer ${await fixture.token('lot-staff')}`,
      'content-type': 'application/json',
    };
    const existingId = randomUUID();
    await admin.query("INSERT INTO auction_app.auction (id, title, version) VALUES ($1, 'Existing auction', 1)", [existingId]);
    assert.equal((await fetch(`${base}/staff/auctions/${existingId}/lots`, {
      method: 'POST', headers,
      body: JSON.stringify({ title: 'Blocked lot', description: null, openingBidCents: '1000', incrementCents: '100' }),
    })).status, 400);
    assert.deepEqual(await (await fetch(`${base}/staff/auctions/${existingId}/lots`, { headers })).json(), []);
    const richDescription = 'auctionpro-rich-v1:' + JSON.stringify({ ops: [{ insert: 'Important', attributes: { bold: true } }, { insert: '\n' }] });
    const richDetails = {
        version: 0, sellerId: null, title: 'Rich description', description: richDescription,
        closesAt: null, collectionLocation: null, collectionInstructions: null, startsAt: null,
        timeZone: null, terms: null, buyerPremiumPercent: null, depositRequired: null,
        depositAmountCents: null, defaultOpeningBidCents: '1000', defaultBidIncrementCents: '100',
    };
    const unsafe = 'auctionpro-rich-v1:' + JSON.stringify({ ops: [{ insert: 'link', attributes: { link: 'javascript:alert(1)' } }, { insert: '\n' }] });
    assert.equal((await fetch(`${base}/staff/auctions`, { method: 'POST', headers, body: JSON.stringify({ ...richDetails, description: unsafe }) })).status, 400);
    const embedded = 'auctionpro-rich-v1:' + JSON.stringify({ ops: [{ insert: { video: 'https://example.org/video' } }, { insert: '\n' }] });
    assert.equal((await fetch(`${base}/staff/auctions`, { method: 'POST', headers, body: JSON.stringify({ ...richDetails, description: embedded }) })).status, 400);
    const richSaved = await fetch(`${base}/staff/auctions`, { method: 'POST', headers, body: JSON.stringify(richDetails) });
    assert.equal(richSaved.status, 201);
    const richId = ((await richSaved.json()) as { id: string }).id;
    const richAuctions = await (await fetch(`${base}/staff/auctions`, { headers })).json() as Array<Record<string, unknown>>;
    assert.equal(richAuctions.find(item => item.id === richId)?.description, richDescription);
    const saved = await fetch(`${base}/staff/auctions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        version: 0,
        sellerId: null,
        title: 'Synthetic auction',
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
        softCloseWindowSeconds: '120',
        softCloseDurationSeconds: '180',
        softCloseCap: '3',
        closingType: 'soft',
        closingScope: 'lot',
      }),
    });
    assert.equal(saved.status, 201);
    const { id } = (await saved.json()) as { id: string };
    const auctions = await (await fetch(`${base}/staff/auctions`, { headers })).json() as Array<Record<string, unknown>>;
    const auction = auctions.find((item) => item.id === id);
    assert.equal(auction?.defaultOpeningBidCents, '1000');
    assert.equal(auction?.defaultBidIncrementCents, '100');
    assert.equal(auction?.softCloseWindowSeconds, '120');
    assert.equal(auction?.softCloseDurationSeconds, '180');
    assert.equal(auction?.softCloseCap, '3');
    assert.equal(auction?.closingType, 'soft');
    assert.equal(auction?.closingScope, 'lot');
    await assert.rejects(
      admin.query('UPDATE auction_app.auction SET soft_close_window_seconds = NULL WHERE id = $1', [id]),
      (error: { code?: string }) => error.code === '23514',
    );
    assert.equal((await admin.query("SELECT has_column_privilege('staff_runtime', 'auction_app.auction', 'soft_close_cap', 'UPDATE') AS allowed")).rows[0].allowed, false);
    assert.equal((await admin.query("SELECT has_column_privilege('staff_runtime', 'auction_app.auction', 'closing_type', 'UPDATE') AS allowed")).rows[0].allowed, false);
    await assert.rejects(admin.query("UPDATE auction_app.auction SET closing_scope = NULL WHERE id = $1", [id]), (error: { code?: string }) => error.code === '23514');
    const response = await fetch(`${base}/staff/auctions/${id}/lots`, { headers });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
    const created = await fetch(`${base}/staff/auctions/${id}/lots`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Synthetic lot',
        description: null,
        openingBidCents: '1000',
        incrementCents: '100',
      }),
    });
    assert.equal(created.status, 201);
    const lot = (await created.json()) as { id: string; number: number };
    assert.equal(lot.number, 1);
    const listed = await fetch(`${base}/staff/auctions/${id}/lots`, { headers });
    assert.deepEqual(await listed.json(), [
      {
        id: lot.id,
        number: 1,
        version: 1,
        title: 'Synthetic lot',
        description: null,
        openingBidCents: '1000',
        incrementCents: '100',
      },
    ]);
    const editBody = {
      version: 1,
      title: 'Updated lot',
      description: 'Description',
      openingBidCents: '2000',
      incrementCents: '200',
    };
    const edited = await fetch(`${base}/staff/auctions/${id}/lots/${lot.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(editBody),
    });
    assert.equal(edited.status, 200);
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/lots/${lot.id}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify(editBody),
        })
      ).status,
      409,
    );
    assert.deepEqual(await (await fetch(`${base}/staff/auctions/${id}/lots`, { headers })).json(), [
      {
        id: lot.id,
        number: 1,
        version: 2,
        title: 'Updated lot',
        description: 'Description',
        openingBidCents: '2000',
        incrementCents: '200',
      },
    ]);
    const currentAuction = ((await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<Record<string, unknown>>).find((row) => row.id === id)!;
    const details = { ...currentAuction };
    delete details.id;
    delete details.status;
    delete details.currency;
    for (const invalid of [
      { softCloseWindowSeconds: '0' },
      { softCloseDurationSeconds: '60' },
      { softCloseCap: '0' },
      { softCloseWindowSeconds: null },
      { closingScope: null },
      { closingType: 'hard', closingScope: null },
    ]) {
      assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
        method: 'PUT', headers, body: JSON.stringify({ ...details, ...invalid }),
      })).status, 400);
    }
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers,
      body: JSON.stringify({ ...details, defaultOpeningBidCents: '3000', defaultBidIncrementCents: '300', softCloseDurationSeconds: '240' }),
    })).status, 200);
    const afterRules = ((await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<Record<string, unknown>>).find((row) => row.id === id)!;
    assert.equal(afterRules.softCloseDurationSeconds, '240');
    const audit = await admin.query("SELECT previous_soft_close, soft_close FROM auction_app.publication_audit WHERE auction_id = $1 AND action = 'closing_rules_changed' ORDER BY occurred_at", [id]);
    assert.equal(audit.rowCount, 2);
    assert.deepEqual(audit.rows[1].previous_soft_close, { window: '120', duration: '180', cap: '3' });
    assert.deepEqual(audit.rows[1].soft_close, { window: '120', duration: '240', cap: '3' });
    await admin.query("ALTER TABLE auction_app.publication_audit ADD CONSTRAINT reject_closing_audit CHECK (action <> 'closing_rules_changed') NOT VALID");
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...details, version: 2, softCloseDurationSeconds: '300' }),
    })).status, 400);
    const afterFailedAudit = ((await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<Record<string, unknown>>).find((row) => row.id === id)!;
    assert.equal(afterFailedAudit.softCloseDurationSeconds, '240');
    assert.equal(afterFailedAudit.version, 2);
    await admin.query('ALTER TABLE auction_app.publication_audit DROP CONSTRAINT reject_closing_audit');
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers,
      body: JSON.stringify({ ...details, version: 2, defaultOpeningBidCents: null, defaultBidIncrementCents: null }),
    })).status, 400);
    const oldDefaults = { title: 'Second lot', description: null, openingBidCents: '1000', incrementCents: '100' };
    assert.equal((await fetch(`${base}/staff/auctions/${id}/lots`, { method: 'POST', headers, body: JSON.stringify(oldDefaults) })).status, 201);
    assert.equal((await fetch(`${base}/staff/auctions/${id}/lots`, { method: 'POST', headers, body: JSON.stringify({ ...oldDefaults, openingBidCents: '3000', incrementCents: '300' }) })).status, 201);
    const afterDefaults = await (await fetch(`${base}/staff/auctions/${id}/lots`, { headers })).json() as Array<Record<string, unknown>>;
    assert.equal(afterDefaults[0].openingBidCents, '2000');
    assert.equal(afterDefaults[0].incrementCents, '200');
    assert.equal(afterDefaults[1].openingBidCents, '1000');
    assert.equal(afterDefaults[1].incrementCents, '100');
    assert.equal(afterDefaults[2].openingBidCents, '3000');
    assert.equal(afterDefaults[2].incrementCents, '300');
    const hard = { ...details, version: 2, closingType: 'hard', closingScope: null, softCloseWindowSeconds: null, softCloseDurationSeconds: null, softCloseCap: null };
    await admin.query("ALTER TABLE auction_app.publication_audit ADD CONSTRAINT reject_mode_audit CHECK (action <> 'closing_mode_changed') NOT VALID");
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, { method: 'PUT', headers, body: JSON.stringify(hard) })).status, 400);
    const rolledBack = ((await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<Record<string, unknown>>).find((row) => row.id === id)!;
    assert.equal(rolledBack.closingType, 'soft');
    assert.equal(rolledBack.softCloseDurationSeconds, '240');
    assert.equal(rolledBack.version, 2);
    await admin.query('ALTER TABLE auction_app.publication_audit DROP CONSTRAINT reject_mode_audit');
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, { method: 'PUT', headers, body: JSON.stringify(hard) })).status, 200);
    const hardSaved = ((await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<Record<string, unknown>>).find((row) => row.id === id)!;
    assert.equal(hardSaved.closingType, 'hard');
    assert.equal(hardSaved.closingScope, null);
    assert.equal(hardSaved.softCloseWindowSeconds, null);
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...details, version: 3, closingType: 'soft', closingScope: 'auction' }) })).status, 200);
    const modes = await admin.query("SELECT previous_soft_close, soft_close FROM auction_app.publication_audit WHERE auction_id = $1 AND action = 'closing_mode_changed'", [id]);
    assert.ok(modes.rows.some((row) => row.previous_soft_close.type === 'soft' && row.soft_close.type === 'hard'));
    assert.ok(modes.rows.some((row) => row.previous_soft_close.type === 'hard' && row.soft_close.type === 'soft'));
    assert.equal((await fetch(`${base}/staff/auctions/${id}/lots`)).status, 401);
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/lots`, {
          headers: { authorization: `Bearer ${await fixture.token('unmapped')}` },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/lots`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: ' ',
            description: null,
            openingBidCents: '1000',
            incrementCents: '100',
          }),
        })
      ).status,
      400,
    );
    for (const amounts of [
      { openingBidCents: '-1', incrementCents: '100' },
      { openingBidCents: '1000', incrementCents: '0' },
      { openingBidCents: '9223372036854775808', incrementCents: '1' },
      { openingBidCents: 1000, incrementCents: '1' },
    ]) {
      assert.equal(
        (
          await fetch(`${base}/staff/auctions/${id}/lots`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ title: 'Invalid', description: null, ...amounts }),
          })
        ).status,
        400,
      );
    }
    assert.equal((await fetch(`${base}/auctions/${id}/lots`)).status, 404);
    await admin.query("UPDATE auction_app.auction SET status = 'published' WHERE id = $1", [id]);
    assert.equal((await fetch(`${base}/staff/auctions/${id}/lots`, { headers })).status, 409);
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/lots`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: 'Denied lot',
            description: null,
            openingBidCents: '1000',
            incrementCents: '100',
          }),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/lots/${lot.id}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...editBody, version: 2 }),
        })
      ).status,
      409,
    );
    await admin.query("UPDATE auction_app.auction SET status = 'published', starts_at = '2020-01-01T00:00:00Z' WHERE id = $1", [id]);
    const opened = ((await (await fetch(`${base}/staff/auctions`, { headers })).json()) as Array<Record<string, unknown>>).find((row) => row.id === id)!;
    const openedDetails = { ...opened };
    delete openedDetails.id; delete openedDetails.status; delete openedDetails.currency;
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...openedDetails, softCloseDurationSeconds: '300' }),
    })).status, 409);
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...openedDetails, closingType: 'hard', closingScope: null, softCloseWindowSeconds: null, softCloseDurationSeconds: null, softCloseCap: null }),
    })).status, 409);
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...openedDetails, startsAt: '2099-01-01T00:00:00Z' }),
    })).status, 409);
    await admin.query('UPDATE auction_app.account SET is_active = false WHERE id = $1', [actor]);
    assert.equal((await fetch(`${base}/staff/auctions/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...openedDetails, softCloseDurationSeconds: '300' }),
    })).status, 403);
    assert.equal((await fetch(`${base}/staff/auctions/${id}/lots`, { headers })).status, 403);
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/lots`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: 'Denied lot',
            description: null,
            openingBidCents: '1000',
            incrementCents: '100',
          }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/staff/auctions/${id}/lots/${lot.id}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify(editBody),
        })
      ).status,
      403,
    );
  } finally {
    if (server)
      await new Promise<void>((resolve, reject) =>
        server!.close((error) => (error ? reject(error) : resolve())),
      );
    await staffPool.end();
    await publicPool.end();
    await admin.end();
    await fixture.close();
  }
});
