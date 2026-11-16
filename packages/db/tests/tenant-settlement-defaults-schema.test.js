const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setLocalTenantContext } = require('../tenant-context');
const { loadDotEnv } = require('../../../scripts/db-env');

loadDotEnv();

const testRunSuffix = process.env.AUCTIONPRO_TEST_RUN_ID || process.pid;
const testTenantSlugs = [
  `settlement-default-tenant-a-${testRunSuffix}`,
  `settlement-default-tenant-b-${testRunSuffix}`,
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

async function createFixture(client) {
  await cleanupFixture(client);

  const tenants = {};

  for (const slug of testTenantSlugs) {
    const result = await client.query(
      `
      insert into tenants (slug, company_name)
      values ($1, $2)
      returning id
      `,
      [slug, `${slug} company`],
    );
    tenants[slug] = result.rows[0].id;
  }

  return tenants;
}

async function cleanupFixture(client) {
  const result = await client.query(
    `
    select id, slug
    from tenants
    where slug = any($1::text[])
    `,
    [testTenantSlugs],
  );

  for (const tenant of result.rows) {
    await withTransaction(
      client,
      {
        actorType: 'system',
        requestId: `settlement-default-cleanup-${tenant.slug}`,
        tenantId: tenant.id,
      },
      () =>
        client.query('delete from tenant_settlement_defaults where tenant_id = $1', [tenant.id]),
    );
  }

  await client.query('delete from tenants where slug = any($1::text[])', [testTenantSlugs]);
}

async function insertDefaults(client, tenantId, requestId, overrides = {}) {
  const values = {
    buyerPremiumRate: '15.0000',
    invoiceApprovalMode: 'approval_required',
    invoiceFooter: null,
    paymentTerms: 'Payment due within 14 days.',
    taxBase: 'hammer_plus_premium',
    taxRate: '5.0000',
    ...overrides,
  };

  return withTransaction(client, { actorType: 'staff_user', requestId, tenantId }, async () => {
    const result = await client.query(
      `
        insert into tenant_settlement_defaults (
          tenant_id, buyer_premium_rate, tax_rate, tax_base,
          invoice_approval_mode, payment_terms, invoice_footer
        )
        values ($1, $2::numeric, $3::numeric, $4, $5, $6, $7)
        returning revision, rounding_policy
        `,
      [
        tenantId,
        values.buyerPremiumRate,
        values.taxRate,
        values.taxBase,
        values.invoiceApprovalMode,
        values.paymentTerms,
        values.invoiceFooter,
      ],
    );
    return result.rows[0];
  });
}

test('tenant settlement defaults have forced RLS and only approved app grants', async () => {
  await withClient(connectionStringFor('DB_ADMIN_URL'), async (client) => {
    const table = await client.query(`
      select pg_get_userbyid(c.relowner) as owner, c.relrowsecurity, c.relforcerowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'tenant_settlement_defaults'
    `);
    assert.deepEqual(table.rows[0], {
      owner: 'auctionpro_migrator',
      relforcerowsecurity: true,
      relrowsecurity: true,
    });

    const grants = await client.query(`
      select
        has_table_privilege('auctionpro_app', 'tenant_settlement_defaults', 'select') as can_select,
        has_table_privilege('auctionpro_app', 'tenant_settlement_defaults', 'insert') as can_insert,
        has_table_privilege('auctionpro_app', 'tenant_settlement_defaults', 'update') as can_update,
        has_table_privilege('auctionpro_app', 'tenant_settlement_defaults', 'delete') as can_delete,
        has_table_privilege('auctionpro_worker', 'tenant_settlement_defaults', 'select') as worker_can_select
    `);
    assert.deepEqual(grants.rows[0], {
      can_delete: false,
      can_insert: true,
      can_select: true,
      can_update: true,
      worker_can_select: false,
    });
  });
});

test('tenant settlement defaults enforce typed constraints and preserve explicit zero rates', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const tenants = await createFixture(migrator);
    const tenantA = tenants[testTenantSlugs[0]];

    try {
      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        const inserted = await insertDefaults(app, tenantA, 'settlement-default-zero-rates', {
          buyerPremiumRate: '0.0000',
          taxBase: 'hammer',
          taxRate: '0.0000',
        });
        assert.deepEqual(inserted, { revision: '1', rounding_policy: 'per_line_half_up_2dp' });

        await withTransaction(
          app,
          {
            actorType: 'staff_user',
            requestId: 'settlement-default-invalid-rate',
            tenantId: tenantA,
          },
          async () => {
            await assert.rejects(
              app.query(
                `
                update tenant_settlement_defaults
                set buyer_premium_rate = 100.0001
                where tenant_id = $1
                `,
                [tenantA],
              ),
              /tenant_settlement_defaults_buyer_premium_rate_chk/,
            );
          },
        );

        const invalidCases = [
          {
            name: 'invalid tax base',
            column: 'tax_base',
            value: 'not-a-tax-base',
            constraint: 'tenant_settlement_defaults_tax_base_chk',
          },
          {
            name: 'invalid approval mode',
            column: 'invoice_approval_mode',
            value: 'not-an-approval-mode',
            constraint: 'tenant_settlement_defaults_invoice_approval_mode_chk',
          },
          {
            name: 'blank payment terms',
            column: 'payment_terms',
            value: '   ',
            constraint: 'tenant_settlement_defaults_payment_terms_chk',
          },
          {
            name: 'overlong invoice footer',
            column: 'invoice_footer',
            value: 'x'.repeat(4001),
            constraint: 'tenant_settlement_defaults_invoice_footer_chk',
          },
        ];

        for (const invalidCase of invalidCases) {
          await withTransaction(
            app,
            {
              actorType: 'staff_user',
              requestId: `settlement-default-${invalidCase.name.replaceAll(' ', '-')}`,
              tenantId: tenantA,
            },
            () =>
              assert.rejects(
                app.query(
                  `update tenant_settlement_defaults set ${invalidCase.column} = $1 where tenant_id = $2`,
                  [invalidCase.value, tenantA],
                ),
                new RegExp(invalidCase.constraint),
                invalidCase.name,
              ),
          );
        }
      });
    } finally {
      await cleanupFixture(migrator);
    }
  });
});

test('tenant settlement defaults deny missing-context and cross-tenant access', async () => {
  await withClient(connectionStringFor('MIGRATOR_DATABASE_URL'), async (migrator) => {
    const tenants = await createFixture(migrator);
    const tenantA = tenants[testTenantSlugs[0]];
    const tenantB = tenants[testTenantSlugs[1]];

    try {
      await withClient(connectionStringFor('DATABASE_URL'), async (app) => {
        await insertDefaults(app, tenantA, 'settlement-default-tenant-a');
        await insertDefaults(app, tenantB, 'settlement-default-tenant-b');

        const missingContext = await app.query('select tenant_id from tenant_settlement_defaults');
        assert.deepEqual(missingContext.rows, []);

        await withTransaction(
          app,
          {
            actorType: 'staff_user',
            requestId: 'settlement-default-cross-tenant',
            tenantId: tenantA,
          },
          async () => {
            const visible = await app.query('select tenant_id from tenant_settlement_defaults');
            assert.deepEqual(visible.rows, [{ tenant_id: tenantA }]);
            await assert.rejects(
              app.query(
                `
                insert into tenant_settlement_defaults (
                  tenant_id, tax_rate, tax_base, rounding_policy
                ) values ($1, 0.0000, 'hammer', 'per_line_half_up_2dp')
                `,
                [tenantB],
              ),
              /row-level security policy/,
            );
          },
        );
      });
    } finally {
      await cleanupFixture(migrator);
    }
  });
});
