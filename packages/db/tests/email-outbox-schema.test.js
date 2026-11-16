const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testRunSuffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
const testTenantSlugs = [
  `email-outbox-tenant-a-${testRunSuffix}`,
  `email-outbox-tenant-b-${testRunSuffix}`,
];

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
    await setLocalTenantContext(client, context);
    const result = await callback();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

async function cleanupTenants(client, slugs = testTenantSlugs) {
  const tenantResult = await client.query(
    `
    select id, slug
    from tenants
    where slug = any($1::text[])
    `,
    [slugs],
  );

  for (const tenant of tenantResult.rows) {
    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: `email-outbox-cleanup-${tenant.slug}`,
        tenantId: tenant.id,
      },
      async () => {
        await client.query('delete from audit_events where tenant_id = $1', [tenant.id]);
        await client.query('delete from email_outbox where tenant_id = $1', [tenant.id]);
      },
    );
  }

  await client.query('delete from tenants where slug = any($1::text[])', [slugs]);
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

async function setupTenants(client, slugs = testTenantSlugs) {
  await cleanupTenants(client, slugs);

  return {
    tenantA: await createTenant(client, slugs[0], 'Email Outbox Tenant A'),
    tenantB: await createTenant(client, slugs[1], 'Email Outbox Tenant B'),
  };
}

async function queueEmail(client, tenantId, dedupeKey, overrides = {}) {
  const result = await client.query(
    `
    select queue_email_outbox(
      $1::uuid,
      null::uuid,
      null::uuid,
      null::uuid,
      null::uuid,
      $2::citext,
      $3::text,
      $4::jsonb,
      $5::text
    ) as id
    `,
    [
      tenantId,
      overrides.recipientEmail || 'bidder@example.test',
      overrides.templateKey || 'test_template',
      JSON.stringify(overrides.payload || { lotId: 'example-lot' }),
      dedupeKey,
    ],
  );

  return result.rows[0].id;
}

async function makeQueuedEmailsDue(client, tenantId, dedupePrefix) {
  await withTransaction(
    client,
    { actorType: 'system', requestId: `email-outbox-due-${dedupePrefix}`, tenantId },
    () =>
      client.query(
        `
        update email_outbox
        set next_attempt_at = now() - interval '10 years'
        where tenant_id = $1
          and dedupe_key like $2
        `,
        [tenantId, `${dedupePrefix}%`],
      ),
  );
}

test('email_outbox schema, RLS, indexes, ownership, and grants are narrow', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const schema = await client.query(
      `
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'email_outbox'
      order by ordinal_position
      `,
    );

    assert.deepEqual(
      schema.rows.map((row) => row.column_name),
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

    const checks = await client.query(
      `
      select
        c.relrowsecurity as rls_enabled,
        c.relforcerowsecurity as rls_forced,
        pg_get_userbyid(c.relowner) as table_owner,
        to_regclass('public.email_outbox_worker_idx') is not null as has_worker_index,
        has_table_privilege('auctionpro_app', 'email_outbox', 'select') as app_can_select,
        has_table_privilege('auctionpro_app', 'email_outbox', 'insert') as app_can_insert_direct,
        has_table_privilege('auctionpro_worker', 'email_outbox', 'select') as worker_can_select,
        has_table_privilege('auctionpro_worker', 'email_outbox', 'insert') as worker_can_insert,
        has_table_privilege('auctionpro_worker', 'email_outbox', 'update') as worker_can_update,
        has_function_privilege(
          'auctionpro_app',
          'queue_email_outbox(uuid, uuid, uuid, uuid, uuid, citext, text, jsonb, text)',
          'execute'
        ) as app_can_queue,
        has_function_privilege('auctionpro_worker', 'claim_email_outbox_batch(integer, text)', 'execute')
          as worker_can_claim,
        has_function_privilege('auctionpro_worker', 'mark_email_outbox_sent(uuid, uuid, timestamptz)', 'execute')
          as worker_can_mark_sent,
        has_function_privilege('auctionpro_worker', 'mark_email_outbox_retrying(uuid, uuid, text, integer, integer)', 'execute')
          as worker_can_mark_retrying,
        has_function_privilege('auctionpro_worker', 'mark_email_outbox_failed(uuid, uuid, text)', 'execute')
          as worker_can_mark_failed,
        has_function_privilege('auctionpro_worker', 'email_outbox_operational_counts()', 'execute')
          as worker_can_read_operational_counts,
        has_function_privilege('auctionpro_worker', 'recover_stale_email_outbox_processing(integer, integer)', 'execute')
          as worker_can_recover,
        has_function_privilege(
          'auctionpro_app',
          'claim_email_outbox_batch(integer, text)',
          'execute'
        ) as app_can_claim,
        has_function_privilege(
          'auctionpro_app',
          'mark_email_outbox_sent(uuid, uuid, timestamptz)',
          'execute'
        ) as app_can_mark_sent,
        has_function_privilege(
          'auctionpro_app',
          'mark_email_outbox_retrying(uuid, uuid, text, integer, integer)',
          'execute'
        ) as app_can_mark_retrying,
        has_function_privilege(
          'auctionpro_app',
          'mark_email_outbox_failed(uuid, uuid, text)',
          'execute'
        ) as app_can_mark_failed,
        has_function_privilege(
          'auctionpro_app',
          'email_outbox_operational_counts()',
          'execute'
        ) as app_can_read_operational_counts,
        has_function_privilege(
          'auctionpro_app',
          'recover_stale_email_outbox_processing(integer, integer)',
          'execute'
        ) as app_can_recover
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'email_outbox'
      `,
    );

    assert.deepEqual(checks.rows[0], {
      app_can_claim: false,
      app_can_insert_direct: false,
      app_can_mark_failed: false,
      app_can_mark_retrying: false,
      app_can_mark_sent: false,
      app_can_queue: true,
      app_can_recover: false,
      app_can_read_operational_counts: false,
      app_can_select: true,
      has_worker_index: true,
      rls_enabled: true,
      rls_forced: true,
      table_owner: 'auctionpro_migrator',
      worker_can_claim: true,
      worker_can_insert: false,
      worker_can_mark_failed: true,
      worker_can_mark_retrying: true,
      worker_can_mark_sent: true,
      worker_can_read_operational_counts: true,
      worker_can_recover: true,
      worker_can_select: false,
      worker_can_update: false,
    });
  });
});

test('queue_email_outbox dedupes per tenant and app SELECT is tenant isolated', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const { tenantA, tenantB } = await setupTenants(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const dedupeKey = 'email-outbox-dedupe:test';

      const firstId = await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-queue-a1', tenantId: tenantA },
        () => queueEmail(app, tenantA, dedupeKey),
      );

      const secondId = await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-queue-a2', tenantId: tenantA },
        () => queueEmail(app, tenantA, dedupeKey, { payload: { ignored: true } }),
      );

      assert.equal(secondId, firstId);

      const tenantBId = await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-queue-b1', tenantId: tenantB },
        () => queueEmail(app, tenantB, dedupeKey),
      );

      assert.notEqual(tenantBId, firstId);

      const visibleToA = await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-select-a', tenantId: tenantA },
        () => app.query('select id from email_outbox order by created_at'),
      );
      assert.deepEqual(
        visibleToA.rows.map((row) => row.id),
        [firstId],
      );

      await assert.rejects(
        withTransaction(
          app,
          { actorType: 'staff_user', requestId: 'email-outbox-mismatch', tenantId: tenantA },
          () => queueEmail(app, tenantB, 'email-outbox-tenant-mismatch'),
        ),
        /email outbox tenant mismatch/,
      );

      await assert.rejects(
        withTransaction(
          app,
          { actorType: 'staff_user', requestId: 'email-outbox-direct-insert', tenantId: tenantA },
          () =>
            app.query(
              `
              insert into email_outbox (tenant_id, recipient_email, template_key, payload)
              values ($1, 'direct@example.test', 'direct_template', '{}'::jsonb)
              `,
              [tenantB],
            ),
        ),
        /permission denied|violates row-level security/,
      );
    });

    await cleanupTenants(migrator);
  });
});

test('worker cannot scan email_outbox directly and concurrent claims do not overlap', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const { tenantA } = await setupTenants(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-claim-seed', tenantId: tenantA },
        async () => {
          await queueEmail(app, tenantA, 'email-outbox-claim:1');
          await queueEmail(app, tenantA, 'email-outbox-claim:2');
          await queueEmail(app, tenantA, 'email-outbox-claim:3');
        },
      );
    });
    await makeQueuedEmailsDue(migrator, tenantA, 'email-outbox-claim:');

    const workerA = new Client({ connectionString: connectionStringFor('WORKER_DATABASE_URL') });
    const workerB = new Client({ connectionString: connectionStringFor('WORKER_DATABASE_URL') });
    await workerA.connect();
    await workerB.connect();

    try {
      await assert.rejects(workerA.query('select count(*) from email_outbox'), /permission denied/);

      await workerA.query('begin');
      const firstClaim = await workerA.query(
        `select id from claim_email_outbox_batch(2, 'email-outbox-claim-a') order by id`,
      );
      assert.equal(firstClaim.rowCount, 2);

      const secondClaim = await workerB.query(
        `select id from claim_email_outbox_batch(1, 'email-outbox-claim-b') order by id`,
      );
      assert.equal(secondClaim.rowCount, 1);

      const firstIds = new Set(firstClaim.rows.map((row) => row.id));
      for (const row of secondClaim.rows) {
        assert.equal(firstIds.has(row.id), false);
      }

      await workerA.query('rollback');
    } finally {
      await workerA.end();
      await workerB.end();
    }

    await cleanupTenants(migrator);
  });
});

test('worker safely reclaims only stale processing rows through the narrow recovery function', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const { tenantA, tenantB } = await setupTenants(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      for (const [tenantId, key] of [
        [tenantA, 'email-outbox-recover:stale-a'],
        [tenantB, 'email-outbox-recover:stale-b'],
        [tenantA, 'email-outbox-recover:fresh'],
      ]) {
        await withTransaction(app, { actorType: 'staff_user', requestId: key, tenantId }, () =>
          queueEmail(app, tenantId, key),
        );
      }
    });
    await withTransaction(
      migrator,
      { actorType: 'system', requestId: 'email-outbox-recover-state-a', tenantId: tenantA },
      () =>
        migrator.query(
          `update email_outbox set status = 'processing', processing_started_at = case when dedupe_key like '%fresh' then now() else now() - interval '6 minutes' end where dedupe_key like 'email-outbox-recover:%'`,
        ),
    );
    await withTransaction(
      migrator,
      { actorType: 'system', requestId: 'email-outbox-recover-state-b', tenantId: tenantB },
      () =>
        migrator.query(
          `update email_outbox set status = 'processing', processing_started_at = now() - interval '6 minutes' where dedupe_key = 'email-outbox-recover:stale-b'`,
        ),
    );

    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      await assert.rejects(worker.query('select id from email_outbox'), /permission denied/);
      const first = await worker.query(
        'select recover_stale_email_outbox_processing(10, 300) as recovered_count',
      );
      // Recovery scans globally, so unrelated stale rows may also be recovered.
      // Fixture-specific state below proves this fixture is not recovered twice.
      await worker.query('select recover_stale_email_outbox_processing(10, 300)');
      assert.ok(first.rows[0].recovered_count >= 2);
    });
    await withTransaction(
      migrator,
      { actorType: 'system', requestId: 'email-outbox-recover-assert', tenantId: tenantA },
      async () => {
        const rows = await migrator.query(
          `select dedupe_key, status, processing_started_at is null as processing_cleared from email_outbox where dedupe_key like 'email-outbox-recover:%' order by dedupe_key`,
        );
        assert.deepEqual(rows.rows, [
          {
            dedupe_key: 'email-outbox-recover:fresh',
            processing_cleared: false,
            status: 'processing',
          },
          {
            dedupe_key: 'email-outbox-recover:stale-a',
            processing_cleared: true,
            status: 'retrying',
          },
        ]);
      },
    );
    await withTransaction(
      migrator,
      { actorType: 'system', requestId: 'email-outbox-recover-assert-b', tenantId: tenantB },
      async () => {
        const rows = await migrator.query(
          `select dedupe_key, status, processing_started_at is null as processing_cleared from email_outbox where dedupe_key = 'email-outbox-recover:stale-b'`,
        );
        assert.deepEqual(rows.rows, [
          {
            dedupe_key: 'email-outbox-recover:stale-b',
            processing_cleared: true,
            status: 'retrying',
          },
        ]);
      },
    );
    await cleanupTenants(migrator);
  });
});

test('worker transition functions retry with backoff, cap attempts, and sanitize errors', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const { tenantA } = await setupTenants(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-retry-seed', tenantId: tenantA },
        async () => {
          await queueEmail(app, tenantA, 'email-outbox-retry:retrying');
          await queueEmail(app, tenantA, 'email-outbox-retry:failed');
          await queueEmail(app, tenantA, 'email-outbox-retry:sent');
        },
      );
    });
    await makeQueuedEmailsDue(migrator, tenantA, 'email-outbox-retry:');

    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      const claimed = await worker.query(
        `
        select id, tenant_id, dedupe_key
        from claim_email_outbox_batch(3, 'email-outbox-retry-claim')
        order by dedupe_key
        `,
      );
      assert.equal(claimed.rowCount, 3);

      const byKey = new Map(claimed.rows.map((row) => [row.dedupe_key, row]));
      const retrying = byKey.get('email-outbox-retry:retrying');
      const failed = byKey.get('email-outbox-retry:failed');
      const sent = byKey.get('email-outbox-retry:sent');

      const retryResult = await worker.query(
        `
        select mark_email_outbox_retrying(
          $1::uuid,
          $2::uuid,
          $3::text,
          3,
          5
        ) as status
        `,
        [retrying.tenant_id, retrying.id, `temporary\n${'x'.repeat(700)}`],
      );
      assert.equal(retryResult.rows[0].status, 'retrying');

      const failedResult = await worker.query(
        `
        select mark_email_outbox_retrying(
          $1::uuid,
          $2::uuid,
          $3::text,
          1,
          5
        ) as status
        `,
        [failed.tenant_id, failed.id, 'permanent\r\nfailure'],
      );
      assert.equal(failedResult.rows[0].status, 'failed');

      const wrongTenantMark = await worker.query(
        "select mark_email_outbox_failed(gen_random_uuid(), $1::uuid, 'wrong tenant') as marked",
        [sent.id],
      );
      assert.equal(wrongTenantMark.rows[0].marked, false);

      const sentResult = await worker.query(
        'select mark_email_outbox_sent($1::uuid, $2::uuid, now()) as marked',
        [sent.tenant_id, sent.id],
      );
      assert.equal(sentResult.rows[0].marked, true);

      const duplicateClaim = await worker.query(
        "select id from claim_email_outbox_batch(1, 'email-outbox-retry-duplicate-claim')",
      );
      assert.equal(
        duplicateClaim.rows.some((row) => row.id === sent.id),
        false,
      );
    });

    await withTransaction(
      migrator,
      { actorType: 'system', requestId: 'email-outbox-retry-assert', tenantId: tenantA },
      async () => {
        const rows = await migrator.query(
          `
          select dedupe_key, status, retry_count, next_attempt_at > created_at as has_backoff,
            sent_at is not null as has_sent_at,
            failed_at is not null as has_failed_at,
            length(last_error) as error_length,
            last_error !~ '[[:cntrl:]]' as error_is_sanitized
          from email_outbox
          where tenant_id = $1
          order by dedupe_key
          `,
          [tenantA],
        );

        assert.deepEqual(rows.rows, [
          {
            dedupe_key: 'email-outbox-retry:failed',
            error_is_sanitized: true,
            error_length: 17,
            has_backoff: false,
            has_failed_at: true,
            has_sent_at: false,
            retry_count: 1,
            status: 'failed',
          },
          {
            dedupe_key: 'email-outbox-retry:retrying',
            error_is_sanitized: true,
            error_length: 512,
            has_backoff: true,
            has_failed_at: false,
            has_sent_at: false,
            retry_count: 1,
            status: 'retrying',
          },
          {
            dedupe_key: 'email-outbox-retry:sent',
            error_is_sanitized: null,
            error_length: null,
            has_backoff: false,
            has_failed_at: false,
            has_sent_at: true,
            retry_count: 0,
            status: 'sent',
          },
        ]);
      },
    );

    await cleanupTenants(migrator);
  });
});

test('worker operational counts expose aggregate retry, stuck, and failed totals without row access', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const slugs = ['email-outbox-counts-tenant-a', 'email-outbox-counts-tenant-b'];
    const { tenantA, tenantB } = await setupTenants(migrator, slugs);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      for (const [tenantId, prefix] of [
        [tenantA, 'email-outbox-counts-a'],
        [tenantB, 'email-outbox-counts-b'],
      ]) {
        await withTransaction(
          app,
          { actorType: 'staff_user', requestId: `${prefix}-seed`, tenantId },
          async () => {
            await queueEmail(app, tenantId, `${prefix}:retry-due`);
            await queueEmail(app, tenantId, `${prefix}:retry-future`);
            await queueEmail(app, tenantId, `${prefix}:processing-stuck`);
            await queueEmail(app, tenantId, `${prefix}:processing-recent`);
            await queueEmail(app, tenantId, `${prefix}:failed`);
          },
        );
      }
    });

    for (const [tenantId, prefix] of [
      [tenantA, 'email-outbox-counts-a'],
      [tenantB, 'email-outbox-counts-b'],
    ]) {
      await withTransaction(
        migrator,
        { actorType: 'system', requestId: `${prefix}-state`, tenantId },
        () =>
          migrator.query(
            `
            update email_outbox
            set
              status = case
                when dedupe_key like $2 then 'retrying'
                when dedupe_key like $4 then 'processing'
                when dedupe_key like $6 then 'failed'
                else status
              end,
              next_attempt_at = case
                when dedupe_key = $1 then now() - interval '1 minute'
                when dedupe_key = $3 then now() + interval '1 hour'
                else next_attempt_at
              end,
              processing_started_at = case
                when dedupe_key = $5 then now() - interval '6 minutes'
                when dedupe_key = $7 then now()
                else processing_started_at
              end,
              failed_at = case when dedupe_key = $8 then now() else failed_at end,
              updated_at = now()
            where tenant_id = $9
              and dedupe_key like $10
            `,
            [
              `${prefix}:retry-due`,
              `${prefix}:retry-%`,
              `${prefix}:retry-future`,
              `${prefix}:processing-%`,
              `${prefix}:processing-stuck`,
              `${prefix}:failed`,
              `${prefix}:processing-recent`,
              `${prefix}:failed`,
              tenantId,
              `${prefix}:%`,
            ],
          ),
      );
    }

    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      await assert.rejects(
        worker.query('select id from email_outbox limit 1'),
        /permission denied/,
      );

      const counts = await worker.query(
        `
        select retry_backlog_count, processing_stuck_count, failed_count
        from email_outbox_operational_counts()
        `,
      );

      assert.equal(typeof counts.rows[0].failed_count, 'number');
      assert.equal(typeof counts.rows[0].processing_stuck_count, 'number');
      assert.equal(typeof counts.rows[0].retry_backlog_count, 'number');
      assert.ok(counts.rows[0].failed_count >= 2);
      assert.ok(counts.rows[0].processing_stuck_count >= 2);
      assert.ok(counts.rows[0].retry_backlog_count >= 2);
    });

    await cleanupTenants(migrator, slugs);
  });
});

test('email outbox writes safe audit events for queued, sent, and failed notifications', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const { tenantA } = await setupTenants(migrator);

    await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
      const queuedId = await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-audit-queue', tenantId: tenantA },
        () =>
          queueEmail(app, tenantA, 'email-outbox-audit:queued', {
            payload: { safe: true, secret: 'payload-must-not-enter-audit' },
            recipientEmail: 'private-recipient@example.test',
          }),
      );

      const duplicateQueuedId = await withTransaction(
        app,
        {
          actorType: 'staff_user',
          requestId: 'email-outbox-audit-queue-duplicate',
          tenantId: tenantA,
        },
        () =>
          queueEmail(app, tenantA, 'email-outbox-audit:queued', {
            payload: { ignored: true },
            recipientEmail: 'other-private-recipient@example.test',
          }),
      );
      assert.equal(duplicateQueuedId, queuedId);

      await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-audit-sent-seed', tenantId: tenantA },
        () => queueEmail(app, tenantA, 'email-outbox-audit:sent'),
      );
      await withTransaction(
        app,
        { actorType: 'staff_user', requestId: 'email-outbox-audit-failed-seed', tenantId: tenantA },
        () => queueEmail(app, tenantA, 'email-outbox-audit:failed'),
      );
    });

    await makeQueuedEmailsDue(migrator, tenantA, 'email-outbox-audit:');

    await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
      const claimed = await worker.query(
        `
        select id, tenant_id, dedupe_key
        from claim_email_outbox_batch(3, 'email-outbox-audit-claim')
        order by dedupe_key
        `,
      );
      assert.equal(claimed.rowCount, 3);

      const byKey = new Map(claimed.rows.map((row) => [row.dedupe_key, row]));
      const sent = byKey.get('email-outbox-audit:sent');
      const failed = byKey.get('email-outbox-audit:failed');
      assert.notEqual(sent, undefined);
      assert.notEqual(failed, undefined);

      const sentResult = await worker.query(
        'select mark_email_outbox_sent($1::uuid, $2::uuid, now()) as marked',
        [sent.tenant_id, sent.id],
      );
      assert.equal(sentResult.rows[0].marked, true);

      const failedResult = await worker.query(
        "select mark_email_outbox_failed($1::uuid, $2::uuid, 'private-recipient@example.test\ntransient-secret') as marked",
        [failed.tenant_id, failed.id],
      );
      assert.equal(failedResult.rows[0].marked, true);
    });

    await withTransaction(
      migrator,
      { actorType: 'system', requestId: 'email-outbox-audit-assert', tenantId: tenantA },
      async () => {
        const audit = await migrator.query(
          `
          select action, metadata
          from audit_events
          where tenant_id = $1
            and action in ('email.queued', 'email.sent', 'email.failed')
          order by action, metadata->>'dedupeKey'
          `,
          [tenantA],
        );

        assert.deepEqual(
          audit.rows.map((row) => `${row.action}:${row.metadata.dedupeKey}`),
          [
            'email.failed:email-outbox-audit:failed',
            'email.queued:email-outbox-audit:failed',
            'email.queued:email-outbox-audit:queued',
            'email.queued:email-outbox-audit:sent',
            'email.sent:email-outbox-audit:sent',
          ],
        );

        const auditJson = JSON.stringify(audit.rows);
        assert.equal(auditJson.includes('private-recipient@example.test'), false);
        assert.equal(auditJson.includes('other-private-recipient@example.test'), false);
        assert.equal(auditJson.includes('payload-must-not-enter-audit'), false);
        assert.equal(auditJson.includes('transient-secret'), false);
      },
    );

    await cleanupTenants(migrator);
  });
});
