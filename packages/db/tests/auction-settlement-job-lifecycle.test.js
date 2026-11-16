const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

// Claims scan the global settlement queue, so run before lot-closing fixtures enqueue jobs.

function connectionStringFor(name) {
  if (!process.env[name]) throw new Error(`Set ${name} before running database tests.`);
  return process.env[name];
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

async function withContext(client, context, callback) {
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

test('settlement jobs use forced RLS and worker function-only grants', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (client) => {
    const relation = await client.query(`
      select c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) as owner
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'settlement_jobs'
    `);
    assert.deepEqual(relation.rows, [
      { relrowsecurity: true, relforcerowsecurity: true, owner: 'auctionpro_migrator' },
    ]);

    const grants = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'settlement_jobs', 'select') as app_can_select,
        has_table_privilege('auctionpro_worker', 'settlement_jobs', 'select') as worker_can_select,
        has_table_privilege('auctionpro_worker', 'settlement_jobs', 'update') as worker_can_update,
        has_function_privilege('auctionpro_worker', 'claim_settlement_jobs(integer,integer)', 'execute') as worker_can_claim,
        has_function_privilege('auctionpro_app', 'claim_settlement_jobs(integer,integer)', 'execute') as app_can_claim,
        exists (
          select 1 from pg_trigger
          where tgname = 'auctions_enqueue_settlement_job_after_close'
        ) as has_close_trigger
    `);
    assert.deepEqual(grants.rows[0], {
      app_can_claim: false,
      app_can_select: true,
      has_close_trigger: true,
      worker_can_claim: true,
      worker_can_select: false,
      worker_can_update: false,
    });

    const retryVisibility = await client.query(`
      select roles::text as roles, qual
      from pg_policies
      where schemaname = 'public'
        and tablename = 'settlement_jobs'
        and policyname = 'settlement_jobs_system_retry_target_select'
    `);
    assert.equal(retryVisibility.rows.length, 1);
    assert.equal(retryVisibility.rows[0].roles, '{auctionpro_system_functions}');
    assert.match(retryVisibility.rows[0].qual, /status = 'retrying'/);
    assert.match(retryVisibility.rows[0].qual, /next_attempt_at > now\(\)/);
    assert.match(retryVisibility.rows[0].qual, /current_tenant_id/);
    assert.match(retryVisibility.rows[0].qual, /settlement_retry_job_id/);
  });
});

test('first auction close enqueues one job and worker claim is lease-bound', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (admin) => {
    const suffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
    const slug = `settlement-job-${suffix}`;
    const previous = await admin.query('select id from tenants where slug = $1', [slug]);
    for (const row of previous.rows) {
      await admin.query('delete from audit_events where tenant_id = $1', [row.id]);
      await admin.query('delete from settlement_jobs where tenant_id = $1', [row.id]);
      await admin.query('delete from auctions where tenant_id = $1', [row.id]);
      await admin.query('delete from tenants where id = $1', [row.id]);
    }
    const tenantId = (
      await admin.query(`insert into tenants (slug, company_name) values ($1, $2) returning id`, [
        slug,
        'Settlement Job Test',
      ])
    ).rows[0].id;
    const auctionId = (
      await admin.query(
        `insert into auctions (
           tenant_id, title, timezone, currency, bidding_opens_at, bidding_closes_at
         ) values ($1, 'Settlement Job Auction', 'UTC', 'CAD', now(), now() + interval '1 day')
         returning id`,
        [tenantId],
      )
    ).rows[0].id;

    try {
      await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
        await withContext(
          migrator,
          { actorType: 'system', requestId: 'settlement-job-close', tenantId },
          async () => {
            await migrator.query(
              `update auctions set status = 'closed', closed_at = now() where tenant_id = $1 and id = $2`,
              [tenantId, auctionId],
            );
            await migrator.query(
              `update auctions set status = 'closed' where tenant_id = $1 and id = $2`,
              [tenantId, auctionId],
            );
          },
        );
      });

      const jobs = await admin.query(
        `select id, tenant_id, auction_id, status, attempt_count from settlement_jobs where tenant_id = $1`,
        [tenantId],
      );
      const jobId = jobs.rows[0].id;
      assert.deepEqual(jobs.rows, [
        {
          id: jobId,
          tenant_id: tenantId,
          auction_id: auctionId,
          status: 'pending',
          attempt_count: 0,
        },
      ]);

      const queuedAudit = await admin.query(
        `select action, metadata->>'jobId' as job_id
           from audit_events
          where tenant_id = $1 and auction_id = $2 and action = 'settlement.job_queued'`,
        [tenantId, auctionId],
      );
      assert.equal(queuedAudit.rows.length, 1);
      assert.equal(queuedAudit.rows[0].job_id, jobId);

      const [claimA, claimB] = await Promise.all(
        [0, 1].map(() =>
          withClient(connectionStringFor('WORKER_DATABASE_URL'), (worker) =>
            worker.query(`select * from claim_settlement_jobs(1, 60)`),
          ),
        ),
      );
      const claims = [...claimA.rows, ...claimB.rows];
      assert.equal(claims.length, 1, 'concurrent workers must not claim the same job twice');
      const [claim] = claims;
      assert.equal(claim.tenant_id, tenantId);
      assert.equal(claim.auction_id, auctionId);
      assert.equal(claim.attempt_count, 1);

      await admin.query(
        `update settlement_jobs
            set lease_expires_at = now() - interval '1 second'
          where tenant_id = $1 and id = $2`,
        [tenantId, claim.id],
      );
      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const recovered = await worker.query(`select recover_stale_settlement_jobs(10) as count`);
        assert.equal(recovered.rows[0].count, 1);
      });
      const recoveredState = await admin.query(
        `select status, claim_token, last_error_code from settlement_jobs
          where tenant_id = $1 and id = $2`,
        [tenantId, claim.id],
      );
      assert.deepEqual(recoveredState.rows, [
        { status: 'retrying', claim_token: null, last_error_code: 'STALE_LEASE' },
      ]);

      await admin.query(
        `update settlement_jobs set next_attempt_at = now() where tenant_id = $1 and id = $2`,
        [tenantId, claim.id],
      );
      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const claimedAgain = await worker.query(`select * from claim_settlement_jobs(1, 60)`);
        assert.equal(claimedAgain.rows.length, 1);
        const retryClaim = claimedAgain.rows[0];
        assert.equal(retryClaim.id, claim.id);
        assert.equal(retryClaim.id, jobId);
        assert.equal(retryClaim.attempt_count, 2);
        await assert.rejects(
          worker.query(`select complete_settlement_job($1, gen_random_uuid())`, [claim.id]),
          /invalid or expired settlement claim/,
        );
        await assert.rejects(
          worker.query(`select complete_settlement_job($1, $2)`, [claim.id, claim.claim_token]),
          /invalid or expired settlement claim/,
        );
        await worker.query('begin');
        try {
          const previousContext = {
            tenantId: '11111111-1111-4111-8111-111111111111',
            retryJobId: '22222222-2222-4222-8222-222222222222',
          };
          await worker.query(
            `select set_config('app.current_tenant_id', $1, true),
                    set_config('app.settlement_retry_job_id', $2, true)`,
            [previousContext.tenantId, previousContext.retryJobId],
          );
          const retry = await worker.query(
            `select retry_settlement_job($1, $2, 'TEST_RETRY', 'integration retry') as status`,
            [retryClaim.id, retryClaim.claim_token],
          );
          assert.equal(retry.rows[0].status, 'retrying');

          const restoredContext = await worker.query(
            `select current_setting('app.current_tenant_id', true) as tenant_id,
                    current_setting('app.settlement_retry_job_id', true) as retry_job_id`,
          );
          assert.deepEqual(restoredContext.rows, [
            {
              tenant_id: previousContext.tenantId,
              retry_job_id: previousContext.retryJobId,
            },
          ]);
          await worker.query('commit');
        } catch (error) {
          await worker.query('rollback').catch(() => {});
          throw error;
        }
      });

      const retryState = await admin.query(
        `select status, next_attempt_at > now() as deferred from settlement_jobs
          where tenant_id = $1 and id = $2`,
        [tenantId, claim.id],
      );
      assert.deepEqual(retryState.rows, [{ status: 'retrying', deferred: true }]);

      await admin.query(
        `update settlement_jobs set next_attempt_at = now() where tenant_id = $1 and id = $2`,
        [tenantId, claim.id],
      );
      await withClient(connectionStringFor('WORKER_DATABASE_URL'), async (worker) => {
        const finalClaim = await worker.query(`select * from claim_settlement_jobs(1, 60)`);
        assert.equal(finalClaim.rows.length, 1);
        assert.equal(finalClaim.rows[0].attempt_count, 3);
        await worker.query(`select complete_settlement_job($1, $2)`, [
          finalClaim.rows[0].id,
          finalClaim.rows[0].claim_token,
        ]);
      });

      const completed = await admin.query(
        `select status, attempt_count, completed_at is not null as completed
           from settlement_jobs where tenant_id = $1`,
        [tenantId],
      );
      assert.deepEqual(completed.rows, [
        { status: 'completed', attempt_count: 3, completed: true },
      ]);
    } finally {
      await admin.query('delete from audit_events where tenant_id = $1', [tenantId]);
      await admin.query('delete from settlement_jobs where tenant_id = $1', [tenantId]);
      await admin.query('delete from auctions where tenant_id = $1', [tenantId]);
      await admin.query('delete from tenants where id = $1', [tenantId]);
    }
  });
});
