const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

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

async function currentContext(client) {
  const result = await client.query(`
    select
      current_setting('app.current_tenant_id', true) as tenant_id,
      current_setting('app.current_actor_type', true) as actor_type,
      current_setting('app.current_actor_user_id', true) as actor_user_id,
      current_setting('app.current_request_id', true) as request_id
  `);

  return result.rows[0];
}

test('setLocalTenantContext sets request context inside an app-role transaction', async () => {
  await withClient(connectionStringFor('DATABASE_URL'), async (client) => {
    await client.query('begin');

    try {
      await setLocalTenantContext(client, {
        tenantId: '00000000-0000-4000-8000-000000000001',
        actorType: 'staff_user',
        actorUserId: '00000000-0000-4000-8000-000000000002',
        requestId: 'request-001',
      });

      assert.deepEqual(await currentContext(client), {
        tenant_id: '00000000-0000-4000-8000-000000000001',
        actor_type: 'staff_user',
        actor_user_id: '00000000-0000-4000-8000-000000000002',
        request_id: 'request-001',
      });
    } finally {
      await client.query('rollback');
    }
  });
});

test('setLocalTenantContext clears missing actor user id inside the current transaction', async () => {
  await withClient(connectionStringFor('DATABASE_URL'), async (client) => {
    await client.query('begin');

    try {
      await setLocalTenantContext(client, {
        tenantId: '00000000-0000-4000-8000-000000000003',
        actorType: 'system',
        requestId: 'request-002',
      });

      assert.deepEqual(await currentContext(client), {
        tenant_id: '00000000-0000-4000-8000-000000000003',
        actor_type: 'system',
        actor_user_id: '',
        request_id: 'request-002',
      });
    } finally {
      await client.query('rollback');
    }
  });
});

test('SET LOCAL tenant context does not leak after transaction commit', async () => {
  await withClient(connectionStringFor('DATABASE_URL'), async (client) => {
    await client.query('begin');
    await setLocalTenantContext(client, {
      tenantId: '00000000-0000-4000-8000-000000000004',
      actorType: 'bidder',
      actorUserId: '00000000-0000-4000-8000-000000000005',
      requestId: 'request-003',
    });
    await client.query('commit');

    assert.deepEqual(await currentContext(client), {
      tenant_id: '',
      actor_type: '',
      actor_user_id: '',
      request_id: '',
    });
  });
});

test('SET LOCAL tenant context does not leak after transaction rollback', async () => {
  await withClient(connectionStringFor('DATABASE_URL'), async (client) => {
    await client.query('begin');
    await setLocalTenantContext(client, {
      tenantId: '00000000-0000-4000-8000-000000000006',
      actorType: 'support_operator',
      actorUserId: '00000000-0000-4000-8000-000000000007',
      requestId: 'request-004',
    });
    await client.query('rollback');

    assert.deepEqual(await currentContext(client), {
      tenant_id: '',
      actor_type: '',
      actor_user_id: '',
      request_id: '',
    });
  });
});

test('setLocalTenantContext rejects unsupported actor types before setting context', async () => {
  await withClient(connectionStringFor('DATABASE_URL'), async (client) => {
    await client.query('begin');

    try {
      await assert.rejects(
        setLocalTenantContext(client, {
          tenantId: '00000000-0000-4000-8000-000000000008',
          actorType: 'auctioneer',
          requestId: 'request-005',
        }),
        /Unsupported actorType/,
      );

      const context = await currentContext(client);

      for (const value of Object.values(context)) {
        assert.ok(value === null || value === '');
      }
    } finally {
      await client.query('rollback');
    }
  });
});
