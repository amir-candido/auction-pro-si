import express from 'express';
import { registrationRoutes, type AppConfig } from './registrations/routes.ts';

export function createApp(config: AppConfig) {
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
  app.use(registrationRoutes(config));
  return app;
}
