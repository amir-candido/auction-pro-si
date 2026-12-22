import pg from 'pg';
import type { FetchImplementation } from 'jose';
import { createApp } from './app.ts';
import { checkBidderDatabase, checkAuctionDatabases } from './db/runtime-checks.ts';
import { createSigningKeyResolver } from './auth/cognito.ts';
import type { readConfig } from './config.ts';
import { localImageStorage } from './image-storage.ts';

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
    let auctions;
    if (config.auctions) {
      const staffPool = new pg.Pool({
        connectionString: config.auctions.staffDatabaseUrl,
        application_name: 'auctionpro-staff-api',
      });
      const publicPool = new pg.Pool({
        connectionString: config.auctions.publicDatabaseUrl,
        application_name: 'auctionpro-public-api',
      });
      additionalPools.push(staffPool, publicPool);
      for (const runtimePool of [staffPool, publicPool]) {
        runtimePool.on('error', () =>
          console.error(JSON.stringify({ event: 'database_pool_error' })),
        );
      }
      await checkAuctionDatabases(staffPool, publicPool);
      auctions = {
        staffPool,
        publicPool,
        issuer: config.auctions.issuer,
        clientId: config.auctions.clientId,
        getKey: createSigningKeyResolver(config.auctions.issuer, fetchKeys),
        imageStorage: config.imageStorageDirectory ? localImageStorage(config.imageStorageDirectory) : undefined,
      };
    }
    const app = createApp({
      pool,
      issuer: config.issuer,
      clientId: config.clientId,
      trustedHosts: config.trustedHosts,
      getKey: createSigningKeyResolver(config.issuer, fetchKeys),
      auctions,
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
