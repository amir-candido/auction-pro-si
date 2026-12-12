import express from 'express';
import { registrationRoutes, type RegistrationDependencies } from './registrations/routes.ts';
import { publicationRoutes, type PublicationConfig } from './publication/routes.ts';
import { settingsRoutes } from './settings/routes.ts';

export type AppDependencies = RegistrationDependencies & {
  trustedHosts: readonly string[];
  publication?: PublicationConfig;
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
  if (config.publication) {
    app.use(publicationRoutes(config.publication));
    app.use(settingsRoutes(config.publication));
  }
  return app;
}
