import express from 'express';
import { registrationRoutes, type RegistrationDependencies } from './registrations/routes.ts';
import { auctionRoutes, type AuctionRoutesConfig } from './auctions/routes.ts';
import { settingsRoutes } from './settings/routes.ts';
import { lotRoutes } from './lots/routes.ts';
import { sellerRoutes } from './sellers/routes.ts';
import { auctionImageRoutes } from './auctions/image-routes.ts';
import { lotPhotoRoutes } from './lots/photo-routes.ts';

export type AppDependencies = RegistrationDependencies & {
  trustedHosts: readonly string[];
  auctions?: AuctionRoutesConfig;
};

export function createApp(config: AppDependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((req, res, next) => {
    if (!config.trustedHosts.includes((req.hostname ?? '').toLowerCase())) {
      res.sendStatus(400);
      return;
    }
    next();
  });
  app.use(
    registrationRoutes({
      pool: config.pool,
      issuer: config.issuer,
      clientId: config.clientId,
      getKey: config.getKey,
    }),
  );
  if (config.auctions) {
    app.use(auctionImageRoutes(config.auctions));
    app.use(lotPhotoRoutes(config.auctions));
    app.use(sellerRoutes(config.auctions));
    app.use(lotRoutes(config.auctions));
    app.use(auctionRoutes(config.auctions));
    app.use(settingsRoutes(config.auctions));
  }
  return app;
}
