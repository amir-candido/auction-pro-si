const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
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

test('dev tenant seeds create tenant-a and tenant-b as active tenants', async () => {
  await withClient(connectionStringFor('DATABASE_URL'), async (client) => {
    const result = await client.query(`
      select slug, company_name, status
      from tenants
      where slug in ('tenant-a', 'tenant-b')
      order by slug
    `);

    assert.deepEqual(result.rows, [
      {
        slug: 'tenant-a',
        company_name: 'Tenant A Auctioneers',
        status: 'active',
      },
      {
        slug: 'tenant-b',
        company_name: 'Tenant B Auctioneers',
        status: 'active',
      },
    ]);
  });
});
