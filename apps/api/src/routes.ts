import { bidderRoutes } from './routes/bidder-routes.ts';
import { publicRoutes } from './routes/public-routes.ts';
import { staffRoutes } from './routes/staff-routes.ts';
import { systemRoutes } from './routes/system-routes.ts';

export const routes = [...systemRoutes, ...publicRoutes, ...bidderRoutes, ...staffRoutes];
