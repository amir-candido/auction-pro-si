const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

let serialTestQueue = Promise.resolve();

function serialTest(name, callback) {
  test(name, async (context) => {
    const run = serialTestQueue.then(() => callback(context));
    serialTestQueue = run.catch(() => {});

    return run;
  });
}

function connectionStringFor(name) {
  const connectionString = process.env[name];

  if (!connectionString) {
    throw new Error(`Set ${name} before running database tests.`);
  }

  return connectionString;
}

async function withClient(connectionString, callback) {
  const client = new Client({ connectionString });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function withTransaction(client, context, callback) {
  await client.query('begin');

  try {
    if (context) {
      await setLocalTenantContext(client, context);
    }

    const result = await callback();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function assertRejectsWithSavepoint(client, queryPromiseFactory, expectedError) {
  await client.query('savepoint expected_error');

  try {
    await assert.rejects(queryPromiseFactory(), expectedError);
  } finally {
    await client.query('rollback to savepoint expected_error');
    await client.query('release savepoint expected_error');
  }
}

async function cleanupRows(client, suffix) {
  const slugPattern = suffix === null ? 'lot-close-%' : `lot-close-${suffix}-%`;
  const emailPattern =
    suffix === null ? 'lot-close-%@example.test' : `lot-close-${suffix}-%@example.test`;
  const tenantResult = await client.query(
    `
    select id, slug
    from tenants
    where slug like $1
    `,
    [slugPattern],
  );

  for (const tenant of tenantResult.rows) {
    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: `lot-close-cleanup-${tenant.slug}`,
        tenantId: tenant.id,
      },
      async () => {
        await client.query('delete from settlement_jobs where tenant_id = $1', [tenant.id]);
        await client.query('delete from broadcast_outbox where tenant_id = $1', [tenant.id]);
        await client.query('delete from email_outbox where tenant_id = $1', [tenant.id]);
        await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
        await client.query('delete from lots where tenant_id = $1', [tenant.id]);
        await client.query('delete from auction_registrations where tenant_id = $1', [tenant.id]);
        await client.query('delete from bidder_profiles where tenant_id = $1', [tenant.id]);
        await client.query('delete from staff_memberships where tenant_id = $1', [tenant.id]);
        await client.query('delete from auctions where tenant_id = $1', [tenant.id]);
      },
    );
  }

  await client.query('delete from users where email like $1', [emailPattern]);
  await client.query('delete from tenants where slug like $1', [slugPattern]);
}

async function createTenant(client, slug, companyName) {
  const result = await client.query(
    `
    insert into tenants (slug, company_name)
    values ($1, $2)
    returning id
    `,
    [slug, companyName],
  );

  return result.rows[0].id;
}

async function createUser(client, email) {
  const result = await client.query(
    `
    insert into users (email)
    values ($1)
    returning id
    `,
    [email],
  );

  return result.rows[0].id;
}

async function createStaffMembership(client, tenantId, userId, role = 'auction_manager') {
  await client.query(
    `
    insert into staff_memberships (tenant_id, user_id, role, status)
    values ($1, $2, $3, 'active')
    `,
    [tenantId, userId, role],
  );
}

async function createAuction(client, tenantId, title, status = 'open') {
  const result = await client.query(
    `
    insert into auctions (
      tenant_id,
      title,
      timezone,
      currency,
      bidding_opens_at,
      bidding_closes_at,
      status
    )
    values ($1, $2, 'America/Edmonton', 'CAD', now() - interval '2 hours', now() - interval '1 minute', $3)
    returning id
    `,
    [tenantId, title, status],
  );

  return result.rows[0].id;
}

async function createLot(client, tenantId, auctionId, lotNumber, options = {}) {
  const status = options.status || 'open';
  const closeExpression = options.closeExpression || "now() - interval '5 minutes'";
  const result = await client.query(
    `
    insert into lots (
      tenant_id,
      auction_id,
      lot_number,
      title,
      opening_bid_amount,
      minimum_bid_increment,
      scheduled_close_at,
      effective_close_at,
      status
    )
    values ($1, $2, $3, $4, 100, 10, ${closeExpression}, ${closeExpression}, $5)
    returning id
    `,
    [tenantId, auctionId, lotNumber, `Lot close lot ${lotNumber}`, status],
  );

  return result.rows[0].id;
}

async function createBidderProfile(client, tenantId, userId, email) {
  const result = await client.query(
    `
    insert into bidder_profiles (
      tenant_id,
      user_id,
      first_name,
      last_name,
      email
    )
    values ($1, $2, 'Lot', 'Closer', $3)
    returning id
    `,
    [tenantId, userId, email],
  );

  return result.rows[0].id;
}

async function createRegistration(client, tenantId, auctionId, profileId, userId) {
  const result = await client.query(
    `
    insert into auction_registrations (
      tenant_id,
      auction_id,
      bidder_profile_id,
      user_id,
      registration_status,
      accepted_terms_at,
      proof_status,
      deposit_status,
      max_winning_lot_limit,
      readiness_status
    )
    values ($1, $2, $3, $4, 'approved', now(), 'not_required', 'not_required', 1, 'ready')
    returning id
    `,
    [tenantId, auctionId, profileId, userId],
  );

  return result.rows[0].id;
}

async function makeLotLeading(client, tenantId, auctionId, lotId, profileId, registrationId) {
  await client.query(
    `
    update lots
    set
      current_bid_amount = 150,
      current_leading_bidder_profile_id = $4,
      current_leading_auction_registration_id = $5,
      bid_count = 1
    where tenant_id = $1
      and auction_id = $2
      and id = $3
    `,
    [tenantId, auctionId, lotId, profileId, registrationId],
  );

  await client.query(
    `
    update auction_registrations
    set
      current_leading_lot_count = 1,
      sold_lot_count = 0,
      total_winning_lot_count = 1
    where tenant_id = $1
      and auction_id = $2
      and id = $3
    `,
    [tenantId, auctionId, registrationId],
  );
}

async function createFixture(client, suffix) {
  // Close workers claim globally. Remove prior lot-close fixtures before adding
  // due lots so later worker tests cannot process unrelated leftovers.
  await cleanupRows(client, null);

  const tenantAId = await createTenant(
    client,
    `lot-close-${suffix}-tenant-a`,
    'Lot Close Tenant A',
  );
  const tenantBId = await createTenant(
    client,
    `lot-close-${suffix}-tenant-b`,
    'Lot Close Tenant B',
  );
  const bidderAUserId = await createUser(client, `lot-close-${suffix}-bidder-a@example.test`);
  const bidderBUserId = await createUser(client, `lot-close-${suffix}-bidder-b@example.test`);
  const staffAUserId = await createUser(client, `lot-close-${suffix}-staff-a@example.test`);
  const staffBUserId = await createUser(client, `lot-close-${suffix}-staff-b@example.test`);

  let auctionAId;
  let soldLotId;
  let passedLotId;
  let futureLotId;
  let inconsistentLotId;
  let profileAId;
  let registrationAId;

  await withTransaction(
    client,
    {
      actorType: 'system',
      requestId: 'lot-close-fixture-a',
      tenantId: tenantAId,
    },
    async () => {
      auctionAId = await createAuction(client, tenantAId, 'Lot Close Auction A');
      soldLotId = await createLot(client, tenantAId, auctionAId, '1', {
        closeExpression: "now() - interval '10 minutes'",
      });
      passedLotId = await createLot(client, tenantAId, auctionAId, '2', {
        closeExpression: "now() - interval '9 minutes'",
      });
      futureLotId = await createLot(client, tenantAId, auctionAId, '3', {
        closeExpression: "now() + interval '1 hour'",
      });
      inconsistentLotId = await createLot(client, tenantAId, auctionAId, '4', {
        closeExpression: "now() - interval '8 minutes'",
      });

      profileAId = await createBidderProfile(
        client,
        tenantAId,
        bidderAUserId,
        `lot-close-${suffix}-bidder-a@example.test`,
      );
      registrationAId = await createRegistration(
        client,
        tenantAId,
        auctionAId,
        profileAId,
        bidderAUserId,
      );

      await makeLotLeading(client, tenantAId, auctionAId, soldLotId, profileAId, registrationAId);

      await client.query(
        `
        update lots
        set current_bid_amount = 125
        where tenant_id = $1
          and auction_id = $2
          and id = $3
        `,
        [tenantAId, auctionAId, inconsistentLotId],
      );
    },
  );

  let auctionBId;
  let tenantBLotId;
  let profileBId;
  let registrationBId;

  await withTransaction(
    client,
    {
      actorType: 'system',
      requestId: 'lot-close-fixture-b',
      tenantId: tenantBId,
    },
    async () => {
      auctionBId = await createAuction(client, tenantBId, 'Lot Close Auction B');
      tenantBLotId = await createLot(client, tenantBId, auctionBId, '1', {
        closeExpression: "now() - interval '7 minutes'",
      });
      profileBId = await createBidderProfile(
        client,
        tenantBId,
        bidderBUserId,
        `lot-close-${suffix}-bidder-b@example.test`,
      );
      registrationBId = await createRegistration(
        client,
        tenantBId,
        auctionBId,
        profileBId,
        bidderBUserId,
      );
    },
  );

  return {
    auctionAId,
    auctionBId,
    bidderAUserId,
    futureLotId,
    inconsistentLotId,
    passedLotId,
    profileAId,
    registrationAId,
    registrationBId,
    soldLotId,
    staffAUserId,
    staffBUserId,
    tenantAId,
    tenantBId,
    tenantBLotId,
  };
}

async function closeDueLots(client, limit, requestId) {
  const result = await client.query('select close_due_lots($1, $2) as result', [limit, requestId]);
  return result.rows[0].result;
}

async function closeLot(client, auctionId, lotId, requestId) {
  const result = await client.query('select close_lot($1, $2, $3) as result', [
    auctionId,
    lotId,
    requestId,
  ]);
  return result.rows[0].result;
}

test(
  'batch and direct close do not deadlock when an auction is locked first',
  { todo: 'T008: source batch locks a lot before the auction' },
  async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (direct) => {
      const fixture = await createFixture(direct, 'lock-barrier');
      await withTransaction(
        direct,
        { actorType: 'system', tenantId: fixture.tenantAId, requestId: 'close-barrier-setup' },
        () =>
          direct.query(
            "update lots set scheduled_close_at = now() - interval '100 years', effective_close_at = now() - interval '100 years' where id = $1",
            [fixture.soldLotId],
          ),
      );
      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (batch) => {
        await direct.query('begin');
        let batchCall;
        let directCall;
        try {
          await setLocalTenantContext(direct, {
            actorType: 'system',
            tenantId: fixture.tenantAId,
            requestId: 'close-barrier-direct',
          });
          await direct.query("set local statement_timeout = '8s'");
          await direct.query('select id from auctions where id = $1 for update', [
            fixture.auctionAId,
          ]);
          const batchPid = (await batch.query('select pg_backend_pid() as pid')).rows[0].pid;
          await batch.query('begin');
          await batch.query("set local statement_timeout = '8s'");
          batchCall = (async () => {
            const result = await closeDueLots(batch, 1, 'close-barrier-batch');
            await batch.query('commit');
            return result;
          })();
          batchCall.catch(() => {});
          let blocked = false;
          for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
            blocked = (
              await direct.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [
                batchPid,
              ])
            ).rows[0].blocked;
            if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          if (!blocked) {
            const early = await batchCall;
            assert.fail(`batch did not block; result: ${JSON.stringify(early)}`);
          }
          directCall = (async () => {
            const result = await closeLot(
              direct,
              fixture.auctionAId,
              fixture.soldLotId,
              'close-barrier-direct',
            );
            await direct.query('commit');
            return result;
          })();
          const results = await Promise.allSettled([batchCall, directCall]);
          assert.deepEqual(
            results.map((result) =>
              result.status === 'rejected' ? result.reason.code : result.status,
            ),
            ['fulfilled', 'fulfilled'],
          );
        } finally {
          await direct.query('rollback').catch(() => {});
          await batch.query('rollback').catch(() => {});
          if (batchCall) await batchCall.catch(() => {});
          if (directCall) await directCall.catch(() => {});
        }
      });
    });
  },
);

serialTest('worker closes a lot through the no-login owned wrapper', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator, 'worker-direct-owner');
    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      await withTransaction(worker, {
        actorType: 'system_worker', tenantId: fixture.tenantAId, requestId: 'worker-direct-owner',
      }, async () => {
        const result = await closeLot(worker, fixture.auctionAId, fixture.soldLotId, 'worker-direct-owner');
        assert.equal(result.status, 'sold');
      });
    });
  });
});

serialTest('lot closing schema prerequisites and worker grants are narrow', async () => {
  // Covers: AE21.7
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const actorTypeCheck = await client.query(
      `
      select pg_get_constraintdef(oid) as definition
      from pg_constraint
      where conname = 'audit_events_actor_type_chk'
      `,
    );

    assert.match(actorTypeCheck.rows[0].definition, /system_worker/);

    const emailOutbox = await client.query(
      `
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'email_outbox'
      order by ordinal_position
      `,
    );

    assert.deepEqual(
      emailOutbox.rows.map((row) => row.column_name),
      [
        'id',
        'tenant_id',
        'auction_id',
        'lot_id',
        'bidder_profile_id',
        'auction_registration_id',
        'recipient_email',
        'template_key',
        'payload',
        'status',
        'retry_count',
        'next_attempt_at',
        'processing_started_at',
        'sent_at',
        'failed_at',
        'last_error',
        'dedupe_key',
        'created_at',
        'updated_at',
        'invoice_id',
      ],
    );

    const grants = await client.query(
      `
      select
        has_function_privilege('auctionpro_worker', 'close_due_lots(integer, text)', 'execute')
          as worker_can_execute_close_due,
        has_function_privilege('auctionpro_worker', 'close_lot(uuid, uuid, text)', 'execute')
          as worker_can_execute_close_lot,
        has_function_privilege('auctionpro_app', 'close_due_lots(integer, text)', 'execute')
          as app_can_execute_close_due,
        has_function_privilege('auctionpro_app', 'close_lot(uuid, uuid, text)', 'execute')
          as app_can_execute_close_lot,
        has_function_privilege('auctionpro_worker', 'close_lot_without_broadcast(uuid, uuid, text)', 'execute')
          as worker_can_execute_inner,
        has_function_privilege('auctionpro_app', 'close_lot_without_broadcast(uuid, uuid, text)', 'execute')
          as app_can_execute_inner,
        pg_get_userbyid((select proowner from pg_proc where oid = 'close_lot(uuid,uuid,text)'::regprocedure))
          as close_lot_owner,
        has_table_privilege('auctionpro_worker', 'lots', 'select') as worker_can_select_lots,
        has_table_privilege('auctionpro_worker', 'lots', 'update') as worker_can_update_lots,
        has_table_privilege('auctionpro_worker', 'email_outbox', 'insert') as worker_can_insert_outbox,
        has_table_privilege('auctionpro_worker', 'audit_events', 'insert') as worker_can_insert_audit,
        (
          select pg_get_userbyid(p.proowner)
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname = 'close_due_lots'
        ) as close_due_owner,
        (
          select not r.rolcanlogin
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          join pg_roles r on r.oid = p.proowner
          where n.nspname = 'public'
            and p.proname = 'close_due_lots'
        ) as close_due_owner_is_no_login,
        (
          select coalesce(array_to_string(p.proconfig, ','), '')
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname = 'close_due_lots'
        ) as close_due_config
      `,
    );

    assert.deepEqual(grants.rows[0], {
      app_can_execute_close_due: false,
      app_can_execute_close_lot: false,
      app_can_execute_inner: false,
      close_due_config: 'search_path=public, pg_temp',
      close_due_owner: 'auctionpro_system_functions',
      close_due_owner_is_no_login: true,
      close_lot_owner: 'auctionpro_system_functions',
      worker_can_execute_close_due: true,
      worker_can_execute_close_lot: true,
      worker_can_execute_inner: false,
      worker_can_insert_audit: false,
      worker_can_insert_outbox: false,
      worker_can_select_lots: false,
      worker_can_update_lots: false,
    });

    const closeDueDefinition = await client.query(
      `
      select pg_get_functiondef('close_due_lots(integer, text)'::regprocedure) as definition
      `,
    );
    const normalizedDefinition = closeDueDefinition.rows[0].definition.replace(/\s+/g, ' ');

    assert.match(
      normalizedDefinition,
      /from lots where status = 'open' and effective_close_at <= now\(\) order by effective_close_at asc, tenant_id asc, auction_id asc, id asc limit v_limit for update skip locked/i,
    );
  });
});

serialTest(
  'global trailing-close worker skips stale lot timing until the auction effective close is due',
  async () => {
    // Covers: AE21.5
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = await createFixture(migrator, 'global-extended');

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-global-extended-setup',
          tenantId: fixture.tenantAId,
        },
        async () => {
          await migrator.query(
            `
            update lots
            set
              scheduled_close_at = timestamptz '0002-01-01 00:00:00+00',
              effective_close_at = case
                when id = $3 then timestamptz '0002-01-01 00:00:00+00'
                else now() + interval '1 hour'
              end
            where tenant_id = $1
              and auction_id = $2
            `,
            [fixture.tenantAId, fixture.auctionAId, fixture.passedLotId],
          );
          await migrator.query(
            `
            update auctions
            set
              bidding_opens_at = timestamptz '0001-01-01 00:00:00+00',
              bidding_closes_at = timestamptz '0002-01-01 00:00:00+00',
              trailing_close_enabled = true,
              soft_close_enabled = false,
              effective_close_at = now() + interval '30 minutes'
            where tenant_id = $1
              and id = $2
            `,
            [fixture.tenantAId, fixture.auctionAId],
          );
        },
      );

      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const summary = await closeDueLots(worker, 1, 'lot-close-global-extended-worker');
        assert.equal(summary.processed, 1);
        assert.equal(summary.skipped, 1);
        assert.equal(summary.passed, 0);
        assert.equal(summary.results[0].result.reason, 'LOT_NOT_DUE');
      });

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-global-extended-assert',
          tenantId: fixture.tenantAId,
        },
        async () => {
          const state = await migrator.query(
            'select status from lots where tenant_id = $1 and id = $2',
            [fixture.tenantAId, fixture.passedLotId],
          );
          assert.equal(state.rows[0].status, 'open');

          await migrator.query(
            `
            update lots
            set effective_close_at = now() + interval '1 hour'
            where tenant_id = $1
              and id = $2
            `,
            [fixture.tenantAId, fixture.passedLotId],
          );
        },
      );
    });
  },
);

serialTest(
  'global trailing-close worker finalizes lots after the final effective close',
  async () => {
    // Covers: AE21.6, AE21.8
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = await createFixture(migrator, 'global-due');

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-global-due-setup',
          tenantId: fixture.tenantAId,
        },
        async () => {
          await migrator.query(
            `
          update lots
          set
            scheduled_close_at = timestamptz '0002-01-01 00:00:00+00',
            effective_close_at = case
              when id = $3 then timestamptz '0002-01-01 00:00:00+00'
              else now() + interval '1 hour'
            end
          where tenant_id = $1
            and auction_id = $2
          `,
            [fixture.tenantAId, fixture.auctionAId, fixture.passedLotId],
          );
          await migrator.query(
            `
          update auctions
          set
            bidding_opens_at = timestamptz '0001-01-01 00:00:00+00',
            bidding_closes_at = timestamptz '0002-01-01 00:00:00+00',
            trailing_close_enabled = true,
            soft_close_enabled = false,
            effective_close_at = now() - interval '1 second'
          where tenant_id = $1
            and id = $2
          `,
            [fixture.tenantAId, fixture.auctionAId],
          );
        },
      );

      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const summary = await closeDueLots(worker, 1, 'lot-close-global-due-worker');
        assert.equal(summary.processed, 1);
        assert.equal(summary.passed, 1);
        assert.equal(summary.failed, 0);
      });

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-global-due-assert',
          tenantId: fixture.tenantAId,
        },
        async () => {
          const state = await migrator.query(
            `
          select
            l.status,
            (select count(*)::integer from email_outbox where tenant_id = $1) as outbox_count
          from lots l
          where l.tenant_id = $1
            and l.id = $2
          `,
            [fixture.tenantAId, fixture.passedLotId],
          );
          assert.deepEqual(state.rows[0], { outbox_count: 0, status: 'passed' });
        },
      );
    });
  },
);

serialTest(
  'close_due_lots finalizes sold and passed lots with counts, audit, and outbox rows',
  async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = await createFixture(migrator, 'batch');

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-rollback-isolate-tenant-a',
          tenantId: fixture.tenantAId,
        },
        async () => {
          await migrator.query(
            `
          update lots
          set
            scheduled_close_at = case
              when id = $3 then now() - interval '100 years'
              when id = $4 then now() - interval '99 years'
              else now() + interval '1 hour'
            end,
            effective_close_at = case
              when id = $3 then now() - interval '100 years'
              when id = $4 then now() - interval '99 years'
              else now() + interval '1 hour'
            end
          where tenant_id = $1
            and auction_id = $2
          `,
            [fixture.tenantAId, fixture.auctionAId, fixture.soldLotId, fixture.passedLotId],
          );
        },
      );

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-rollback-isolate-tenant-b',
          tenantId: fixture.tenantBId,
        },
        async () => {
          await migrator.query(
            `
          update lots
          set
            scheduled_close_at = now() + interval '1 hour',
            effective_close_at = now() + interval '1 hour'
          where tenant_id = $1
          `,
            [fixture.tenantBId],
          );
        },
      );

      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const summary = await closeDueLots(worker, 2, 'lot-close-worker-batch');

        assert.equal(summary.status, 'completed');
        assert.equal(summary.processed, 2);
        assert.equal(summary.sold, 1);
        assert.equal(summary.passed, 1);
      });

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-state-check',
          tenantId: fixture.tenantAId,
        },
        async () => {
          const state = await migrator.query(
            `
          select
            a.status as auction_status,
            l1.status as sold_status,
            l1.final_winner_bidder_profile_id::text,
            l1.final_winner_auction_registration_id::text,
            l1.final_sale_amount::text,
            l1.finalized_at is not null as sold_finalized,
            l2.status as passed_status,
            l2.passed_reason,
            l2.finalized_at is not null as passed_finalized,
            ar.current_leading_lot_count,
            ar.sold_lot_count,
            ar.total_winning_lot_count,
            ar.readiness_status
          from auctions a
          join lots l1
            on l1.tenant_id = a.tenant_id
            and l1.auction_id = a.id
            and l1.id = $3
          join lots l2
            on l2.tenant_id = a.tenant_id
            and l2.auction_id = a.id
            and l2.id = $4
          join auction_registrations ar
            on ar.tenant_id = a.tenant_id
            and ar.auction_id = a.id
            and ar.id = $5
          where a.tenant_id = $1
            and a.id = $2
          `,
            [
              fixture.tenantAId,
              fixture.auctionAId,
              fixture.soldLotId,
              fixture.passedLotId,
              fixture.registrationAId,
            ],
          );

          assert.deepEqual(state.rows[0], {
            auction_status: 'closing',
            current_leading_lot_count: 0,
            final_sale_amount: '150.00',
            final_winner_auction_registration_id: fixture.registrationAId,
            final_winner_bidder_profile_id: fixture.profileAId,
            passed_finalized: true,
            passed_reason: 'no_accepted_bids',
            passed_status: 'passed',
            readiness_status: 'limit_reached',
            sold_finalized: true,
            sold_lot_count: 1,
            sold_status: 'sold',
            total_winning_lot_count: 1,
          });

          const audit = await migrator.query(
            `
          select action, actor_type, request_id
          from audit_events
          where tenant_id = $1
            and auction_id = $2
            and action = any($3::text[])
          order by action
          `,
            [
              fixture.tenantAId,
              fixture.auctionAId,
              ['auction.closing', 'lot.passed', 'lot.sold', 'registration.readiness_changed'],
            ],
          );

          assert.deepEqual(
            audit.rows.map((row) => row.action),
            ['auction.closing', 'lot.passed', 'lot.sold', 'registration.readiness_changed'],
          );
          assert.equal(
            audit.rows.every((row) => row.actor_type === 'system_worker'),
            true,
          );
          assert.equal(
            audit.rows.every((row) => row.request_id === 'lot-close-worker-batch'),
            true,
          );

          const outbox = await migrator.query(
            `
          select template_key, dedupe_key, recipient_email::text
          from email_outbox
          where tenant_id = $1
          order by template_key
          `,
            [fixture.tenantAId],
          );

          assert.deepEqual(outbox.rows, [
            {
              dedupe_key: `lot_sold_winner:${fixture.tenantAId}:${fixture.auctionAId}:${fixture.soldLotId}:${fixture.registrationAId}`,
              recipient_email: 'lot-close-batch-bidder-a@example.test',
              template_key: 'lot_sold_winner',
            },
          ]);
        },
      );
    });
  },
);

serialTest('close_lot skip reasons, tenant context, and inconsistent state are safe', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const fixture = await createFixture(client, 'skip');

    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: 'lot-close-skip-check',
        tenantId: fixture.tenantAId,
      },
      async () => {
        const notDue = await closeLot(
          client,
          fixture.auctionAId,
          fixture.futureLotId,
          'lot-close-not-due',
        );
        assert.equal(notDue.status, 'skipped');
        assert.equal(notDue.reason, 'LOT_NOT_DUE');

        await assertRejectsWithSavepoint(
          client,
          () =>
            closeLot(
              client,
              fixture.auctionAId,
              fixture.inconsistentLotId,
              'lot-close-inconsistent',
            ),
          /inconsistent lot current leader state/,
        );
      },
    );

    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: 'lot-close-cross-tenant',
        tenantId: fixture.tenantAId,
      },
      async () => {
        const crossTenant = await closeLot(
          client,
          fixture.auctionBId,
          fixture.tenantBLotId,
          'lot-close-cross-tenant',
        );
        assert.equal(crossTenant.status, 'skipped');
        assert.equal(crossTenant.reason, 'LOT_NOT_FOUND');
      },
    );

    await withTransaction(client, null, async () => {
      await assertRejectsWithSavepoint(
        client,
        () => closeLot(client, fixture.auctionAId, fixture.futureLotId, 'lot-close-no-context'),
        /missing app.current_tenant_id/,
      );
    });
  });
});

serialTest(
  'close_lot is idempotent after finalization and outbox dedupe keys are enforced',
  async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = await createFixture(migrator, 'idempotent');

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-idempotent-direct',
          tenantId: fixture.tenantAId,
        },
        async () => {
          const first = await closeLot(
            migrator,
            fixture.auctionAId,
            fixture.soldLotId,
            'lot-close-idempotent-direct',
          );
          assert.equal(first.status, 'sold');

          const second = await closeLot(
            migrator,
            fixture.auctionAId,
            fixture.soldLotId,
            'lot-close-idempotent-direct',
          );
          assert.equal(second.status, 'skipped');
          assert.equal(second.reason, 'LOT_ALREADY_FINAL');
          assert.equal(second.lotStatus, 'sold');

          const outbox = await migrator.query(
            `
          select count(*)::integer as count
          from email_outbox
          where tenant_id = $1
            and dedupe_key = $2
          `,
            [
              fixture.tenantAId,
              `lot_sold_winner:${fixture.tenantAId}:${fixture.auctionAId}:${fixture.soldLotId}:${fixture.registrationAId}`,
            ],
          );

          assert.equal(outbox.rows[0].count, 1);
        },
      );
    });
  },
);

for (const firstOutcome of ['commit', 'rollback']) {
  serialTest(`concurrent direct closes finalize once after the first ${firstOutcome}`, async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (first) => {
      const fixture = await createFixture(first, 'concurrent-direct');
      await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (second) => {
        await first.query('begin');
        await second.query('begin');
        let pending;
        try {
          await first.query("set local statement_timeout = '8s'");
          await second.query("set local statement_timeout = '8s'");
          await setLocalTenantContext(first, {
            actorType: 'system', requestId: 'close-concurrent-first', tenantId: fixture.tenantAId,
          });
          await setLocalTenantContext(second, {
            actorType: 'system', requestId: 'close-concurrent-second', tenantId: fixture.tenantAId,
          });
          const firstResult = await closeLot(first, fixture.auctionAId, fixture.soldLotId, 'close-concurrent-first');
          assert.equal(firstResult.status, 'sold');
          const pid = (await second.query('select pg_backend_pid() as pid')).rows[0].pid;
          pending = closeLot(second, fixture.auctionAId, fixture.soldLotId, 'close-concurrent-second');
          pending.catch(() => {});
          let blocked = false;
          for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
            blocked = (await first.query('select cardinality(pg_blocking_pids($1)) > 0 as blocked', [pid])).rows[0].blocked;
            if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.equal(blocked, true, 'second close should wait for the first transaction');
          await first.query(firstOutcome);
          const secondResult = await pending;
          assert.equal(secondResult.status, firstOutcome === 'commit' ? 'skipped' : 'sold');
          if (firstOutcome === 'commit') assert.equal(secondResult.reason, 'LOT_ALREADY_FINAL');
          await second.query('commit');
        } finally {
          await first.query('rollback').catch(() => {});
          if (pending) await pending.catch(() => {});
          await second.query('rollback').catch(() => {});
        }
      });
      await withTransaction(first, {
        actorType: 'system', requestId: 'close-concurrent-read', tenantId: fixture.tenantAId,
      }, async () => {
        const result = await first.query(`
          select (select count(*)::int from email_outbox where tenant_id = $1 and dedupe_key = $2) as emails,
                 (select count(*)::int from audit_events where tenant_id = $1 and lot_id = $3 and action = 'lot.sold') as sold_audits,
                 (select sold_lot_count from auction_registrations where tenant_id = $1 and id = $4) as sold_count,
                 (select status from lots where tenant_id = $1 and id = $3) as status
        `, [fixture.tenantAId,
          `lot_sold_winner:${fixture.tenantAId}:${fixture.auctionAId}:${fixture.soldLotId}:${fixture.registrationAId}`,
          fixture.soldLotId, fixture.registrationAId]);
        assert.deepEqual(result.rows[0], { emails: 1, sold_audits: 1, sold_count: 1, status: 'sold' });
      });
    });
  });
}

serialTest(
  'close_lot queues auction closed summary exactly once when final lot closes auction',
  async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = await createFixture(migrator, 'summary');

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-summary-direct',
          tenantId: fixture.tenantAId,
        },
        async () => {
          await createStaffMembership(
            migrator,
            fixture.tenantAId,
            fixture.staffAUserId,
            'account_owner',
          );
          await migrator.query(
            `
          update lots
          set status = case
              when id = $3 then 'passed'
              else 'withdrawn'
            end,
            finalized_at = now(),
            updated_at = now()
          where tenant_id = $1
            and auction_id = $2
            and id in ($3, $4, $5)
          `,
            [
              fixture.tenantAId,
              fixture.auctionAId,
              fixture.passedLotId,
              fixture.futureLotId,
              fixture.inconsistentLotId,
            ],
          );

          const first = await closeLot(
            migrator,
            fixture.auctionAId,
            fixture.soldLotId,
            'lot-close-summary-direct',
          );
          assert.equal(first.status, 'sold');

          const second = await closeLot(
            migrator,
            fixture.auctionAId,
            fixture.soldLotId,
            'lot-close-summary-direct',
          );
          assert.equal(second.status, 'skipped');
          assert.equal(second.reason, 'LOT_ALREADY_FINAL');

          const outbox = await migrator.query(
            `
          select template_key, dedupe_key, recipient_email::text, payload
          from email_outbox
          where tenant_id = $1
          order by template_key
          `,
            [fixture.tenantAId],
          );

          assert.deepEqual(outbox.rows, [
            {
              dedupe_key: `auction_closed_summary:${fixture.tenantAId}:${fixture.auctionAId}`,
              payload: {
                auctionId: fixture.auctionAId,
                auctionTitle: 'Lot Close Auction A',
                passedLotCount: 1,
                soldLotCount: 1,
                withdrawnLotCount: 2,
              },
              recipient_email: 'lot-close-summary-staff-a@example.test',
              template_key: 'auction_closed_summary',
            },
            {
              dedupe_key: `lot_sold_winner:${fixture.tenantAId}:${fixture.auctionAId}:${fixture.soldLotId}:${fixture.registrationAId}`,
              payload: {
                auctionId: fixture.auctionAId,
                auctionRegistrationId: fixture.registrationAId,
                auctionTitle: 'Lot Close Auction A',
                finalSaleAmount: 150,
                lotId: fixture.soldLotId,
                lotTitle: 'Lot close lot 1',
              },
              recipient_email: 'lot-close-summary-bidder-a@example.test',
              template_key: 'lot_sold_winner',
            },
          ]);
        },
      );
      await cleanupRows(migrator, 'summary');
    });
  },
);

serialTest('close_lot rolls back lot outcome when outbox queue insertion fails', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator, 'queue-failure');

    await assert.rejects(
      withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-queue-failure-direct',
          tenantId: fixture.tenantAId,
        },
        async () => {
          await migrator.query("select set_config('app.email_outbox_force_failure', 'true', true)");
          return closeLot(
            migrator,
            fixture.auctionAId,
            fixture.soldLotId,
            'lot-close-queue-failure-direct',
          );
        },
      ),
      /forced email outbox failure/,
    );

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'lot-close-queue-failure-read-state',
        tenantId: fixture.tenantAId,
      },
      async () => {
        const state = await migrator.query(
          `
          select
            l.status,
            l.final_winner_bidder_profile_id,
            l.final_sale_amount::text,
            ar.current_leading_lot_count,
            ar.sold_lot_count,
            ar.total_winning_lot_count,
            (select count(*)::integer from email_outbox where tenant_id = $1) as outbox_count
          from lots l
          join auction_registrations ar
            on ar.tenant_id = l.tenant_id
            and ar.auction_id = l.auction_id
            and ar.id = $4
          where l.tenant_id = $1
            and l.auction_id = $2
            and l.id = $3
          `,
          [fixture.tenantAId, fixture.auctionAId, fixture.soldLotId, fixture.registrationAId],
        );

        assert.deepEqual(state.rows[0], {
          current_leading_lot_count: 1,
          final_sale_amount: null,
          final_winner_bidder_profile_id: null,
          outbox_count: 0,
          sold_lot_count: 0,
          status: 'open',
          total_winning_lot_count: 1,
        });
      },
    );
  });
});

serialTest('email worker failure after close_lot does not change sold lot outcome', async () => {
  // Covers: AE21.8
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator, 'worker-failure');

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'lot-close-worker-failure-direct',
        tenantId: fixture.tenantAId,
      },
      async () => {
        const result = await closeLot(
          migrator,
          fixture.auctionAId,
          fixture.soldLotId,
          'lot-close-worker-failure-direct',
        );
        assert.equal(result.status, 'sold');
        await migrator.query(
          `
          update email_outbox
          set next_attempt_at = now() - interval '1 day'
          where tenant_id = $1
            and template_key = 'lot_sold_winner'
          `,
          [fixture.tenantAId],
        );
      },
    );

    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      const claimed = await worker.query(
        `
        select id, tenant_id, template_key
        from claim_email_outbox_batch(100, 'lot-close-worker-failure-claim')
        where template_key = 'lot_sold_winner'
        `,
      );
      const claimedRow = claimed.rows.find((row) => row.tenant_id === fixture.tenantAId);
      assert.ok(claimedRow);

      const failed = await worker.query(
        "select mark_email_outbox_failed($1::uuid, $2::uuid, 'simulated close email failure') as marked",
        [claimedRow.tenant_id, claimedRow.id],
      );
      assert.equal(failed.rows[0].marked, true);
    });

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'lot-close-worker-failure-read-state',
        tenantId: fixture.tenantAId,
      },
      async () => {
        const state = await migrator.query(
          `
          select
            l.status,
            l.final_winner_bidder_profile_id::text,
            l.final_winner_auction_registration_id::text,
            l.final_sale_amount::text,
            ar.current_leading_lot_count,
            ar.sold_lot_count,
            ar.total_winning_lot_count,
            eo.status as email_status,
            eo.last_error
          from lots l
          join auction_registrations ar
            on ar.tenant_id = l.tenant_id
            and ar.auction_id = l.auction_id
            and ar.id = $4
          join email_outbox eo
            on eo.tenant_id = l.tenant_id
            and eo.lot_id = l.id
            and eo.template_key = 'lot_sold_winner'
          where l.tenant_id = $1
            and l.auction_id = $2
            and l.id = $3
          `,
          [fixture.tenantAId, fixture.auctionAId, fixture.soldLotId, fixture.registrationAId],
        );

        assert.deepEqual(state.rows[0], {
          current_leading_lot_count: 0,
          email_status: 'failed',
          final_sale_amount: '150.00',
          final_winner_auction_registration_id: fixture.registrationAId,
          final_winner_bidder_profile_id: fixture.profileAId,
          last_error: 'simulated close email failure',
          sold_lot_count: 1,
          status: 'sold',
          total_winning_lot_count: 1,
        });
      },
    );
  });
});

serialTest('close_lot sold readiness recalculation keeps manual block intact', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const fixture = await createFixture(migrator, 'manual-block');

    await withTransaction(
      migrator,
      {
        actorType: 'system',
        requestId: 'lot-close-manual-block',
        tenantId: fixture.tenantAId,
      },
      async () => {
        await migrator.query(
          `
          update auction_registrations
          set
            manual_blocked = true,
            manual_block_reason = 'staff risk review',
            manual_blocked_at = now(),
            manual_blocked_by_user_id = $4,
            readiness_status = 'blocked',
            readiness_blockers = array['manual_blocked']::text[]
          where tenant_id = $1
            and auction_id = $2
            and id = $3
          `,
          [fixture.tenantAId, fixture.auctionAId, fixture.registrationAId, fixture.bidderAUserId],
        );

        const result = await closeLot(
          migrator,
          fixture.auctionAId,
          fixture.soldLotId,
          'lot-close-manual-block',
        );

        assert.equal(result.status, 'sold');

        const state = await migrator.query(
          `
          select
            readiness_status,
            readiness_blockers,
            manual_blocked,
            manual_block_reason,
            manual_blocked_at is not null as manual_blocked_at_set,
            manual_blocked_by_user_id::text,
            current_leading_lot_count,
            sold_lot_count,
            total_winning_lot_count
          from auction_registrations
          where tenant_id = $1
            and auction_id = $2
            and id = $3
          `,
          [fixture.tenantAId, fixture.auctionAId, fixture.registrationAId],
        );

        assert.deepEqual(state.rows[0], {
          current_leading_lot_count: 0,
          manual_block_reason: 'staff risk review',
          manual_blocked: true,
          manual_blocked_at_set: true,
          manual_blocked_by_user_id: fixture.bidderAUserId,
          readiness_blockers: ['manual_blocked', 'limit_reached'],
          readiness_status: 'blocked',
          sold_lot_count: 1,
          total_winning_lot_count: 1,
        });
      },
    );
  });
});

serialTest(
  'close_due_lots reports overdue open lots left after skip-locked selection',
  async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = await createFixture(migrator, 'stuck-count');

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-stuck-count-isolate-tenant-a',
          tenantId: fixture.tenantAId,
        },
        async () => {
          await migrator.query(
            `
          update lots
          set
            scheduled_close_at = case
              when id = $3 then now() - interval '5 minutes'
              else now() + interval '1 hour'
            end,
            effective_close_at = case
              when id = $3 then now() - interval '5 minutes'
              else now() + interval '1 hour'
            end
          where tenant_id = $1
            and auction_id = $2
          `,
            [fixture.tenantAId, fixture.auctionAId, fixture.passedLotId],
          );
        },
      );

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-stuck-count-isolate-tenant-b',
          tenantId: fixture.tenantBId,
        },
        async () => {
          await migrator.query(
            `
          update lots
          set
            scheduled_close_at = now() + interval '1 hour',
            effective_close_at = now() + interval '1 hour'
          where tenant_id = $1
          `,
            [fixture.tenantBId],
          );
        },
      );

      const locker = new Client({ connectionString: connectionStringFor('MIGRATOR_DATABASE_URL') });
      await locker.connect();

      try {
        await locker.query('begin');
        await setLocalTenantContext(locker, {
          actorType: 'system',
          requestId: 'lot-close-stuck-count-lock',
          tenantId: fixture.tenantAId,
        });
        await locker.query(
          `
        select 1
        from lots
        where tenant_id = $1
          and auction_id = $2
          and id = $3
        for update
        `,
          [fixture.tenantAId, fixture.auctionAId, fixture.passedLotId],
        );

        await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
          const summary = await closeDueLots(worker, 1, 'lot-close-stuck-count');

          assert.equal(summary.status, 'completed');
          assert.equal(summary.overdueOpenLots >= 1, true);
        });
      } finally {
        await locker.query('rollback').catch(() => {});
        await locker.end();
      }
    });
  },
);

serialTest(
  'rolling back close_due_lots leaves due lots unchanged and retry closes them safely',
  async () => {
    await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
      const fixture = await createFixture(migrator, 'rollback');

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-rollback-isolate-tenant-a',
          tenantId: fixture.tenantAId,
        },
        async () => {
          await migrator.query(
            `
          update lots
          set
            scheduled_close_at = case
              when id = $3 then now() - interval '100 years'
              else now() + interval '1 hour'
            end,
            effective_close_at = case
              when id = $3 then now() - interval '100 years'
              else now() + interval '1 hour'
            end
          where tenant_id = $1
            and auction_id = $2
          `,
            [fixture.tenantAId, fixture.auctionAId, fixture.soldLotId],
          );
        },
      );

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-rollback-isolate-tenant-b',
          tenantId: fixture.tenantBId,
        },
        async () => {
          await migrator.query(
            `
          update lots
          set
            scheduled_close_at = now() + interval '1 hour',
            effective_close_at = now() + interval '1 hour'
          where tenant_id = $1
          `,
            [fixture.tenantBId],
          );
        },
      );

      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        await worker.query('begin');

        try {
          const rolledBackSummary = await closeDueLots(worker, 1, 'lot-close-crash-before-commit');

          assert.equal(rolledBackSummary.status, 'completed');
          assert.equal(rolledBackSummary.processed, 1);
        } finally {
          await worker.query('rollback');
        }
      });

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-rollback-state-check',
          tenantId: fixture.tenantAId,
        },
        async () => {
          const rolledBackState = await migrator.query(
            `
          select
            status,
            final_sale_amount::text,
            finalized_at,
            final_winner_bidder_profile_id,
            final_winner_auction_registration_id
          from lots
          where tenant_id = $1
            and auction_id = $2
            and id = $3
          `,
            [fixture.tenantAId, fixture.auctionAId, fixture.soldLotId],
          );
          const rolledBackCounts = await migrator.query(
            `
          select current_leading_lot_count, sold_lot_count, total_winning_lot_count
          from auction_registrations
          where tenant_id = $1
            and auction_id = $2
            and id = $3
          `,
            [fixture.tenantAId, fixture.auctionAId, fixture.registrationAId],
          );

          assert.deepEqual(rolledBackState.rows[0], {
            final_sale_amount: null,
            final_winner_auction_registration_id: null,
            final_winner_bidder_profile_id: null,
            finalized_at: null,
            status: 'open',
          });
          assert.deepEqual(rolledBackCounts.rows[0], {
            current_leading_lot_count: 1,
            sold_lot_count: 0,
            total_winning_lot_count: 1,
          });
        },
      );

      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const retrySummary = await closeDueLots(worker, 1, 'lot-close-retry-after-crash');

        assert.equal(retrySummary.status, 'completed');
        assert.equal(retrySummary.processed, 1);
        assert.equal(retrySummary.sold, 1);
      });

      await withTransaction(
        migrator,
        {
          actorType: 'system',
          requestId: 'lot-close-retry-state-check',
          tenantId: fixture.tenantAId,
        },
        async () => {
          const retryState = await migrator.query(
            `
          select
            l.status,
            l.final_sale_amount::text,
            l.finalized_at is not null as finalized,
            ar.current_leading_lot_count,
            ar.sold_lot_count,
            ar.total_winning_lot_count
          from lots l
          join auction_registrations ar
            on ar.tenant_id = l.tenant_id
            and ar.auction_id = l.auction_id
            and ar.id = $4
          where l.tenant_id = $1
            and l.auction_id = $2
            and l.id = $3
          `,
            [fixture.tenantAId, fixture.auctionAId, fixture.soldLotId, fixture.registrationAId],
          );

          assert.deepEqual(retryState.rows[0], {
            current_leading_lot_count: 0,
            final_sale_amount: '150.00',
            finalized: true,
            sold_lot_count: 1,
            status: 'sold',
            total_winning_lot_count: 1,
          });
        },
      );
      await cleanupRows(migrator, 'rollback');
    });
  },
);
