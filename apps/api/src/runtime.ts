import pg from 'pg';
import type { FetchImplementation } from 'jose';
import { createApp } from './app.ts';
import { checkBidderDatabase, checkPublicationDatabases } from './db/runtime-checks.ts';
import { createSigningKeyResolver } from './auth/cognito.ts';
import type { readConfig } from './config.ts';

export async function createRuntime(
  config: ReturnType<typeof readConfig>,
  fetchKeys?: FetchImplementation,
) {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    application_name: 'auctionpro-api',
  });
  pool.on('error', () => {
    console.error(JSON.stringify({ event: 'database_pool_error' }));
  });
  const additionalPools: pg.Pool[] = [];
  try {
    await checkBidderDatabase(pool);
    let publication;
    if (config.publication) {
      const staffPool = new pg.Pool({
        connectionString: config.publication.staffDatabaseUrl,
        application_name: 'auctionpro-staff-api',
      });
      const publicPool = new pg.Pool({
        connectionString: config.publication.publicDatabaseUrl,
        application_name: 'auctionpro-public-api',
      });
      additionalPools.push(staffPool, publicPool);
      for (const runtimePool of [staffPool, publicPool]) {
        runtimePool.on('error', () =>
          console.error(JSON.stringify({ event: 'database_pool_error' })),
        );
      }
      await checkPublicationDatabases(staffPool, publicPool);
      publication = {
        staffPool,
        publicPool,
        issuer: config.publication.issuer,
        clientId: config.publication.clientId,
        getKey: createSigningKeyResolver(config.publication.issuer, fetchKeys),
      };
    }
    const app = createApp({
      pool,
      issuer: config.issuer,
      clientId: config.clientId,
      trustedHosts: config.trustedHosts,
      getKey: createSigningKeyResolver(config.issuer, fetchKeys),
      publication,
    });
    return {
      app,
      close: async () => {
        await Promise.all([pool.end(), ...additionalPools.map((item) => item.end())]);
      },
    };
  } catch (error) {
    await Promise.all([pool.end(), ...additionalPools.map((item) => item.end())]);
    throw error;
  }
}
