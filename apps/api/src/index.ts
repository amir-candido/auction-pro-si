import { createServer } from 'node:http';
import { handleRequest, logApiListenError, logApiListenSuccess } from './api-app.ts';
import { apiServerConfig } from '../../../packages/shared/src/index.ts';

export { handleRequest } from './api-app.ts';

export function startApiServer(): void {
  const config = apiServerConfig();
  const server = createServer(handleRequest);

  server.on('error', (error) => {
    logApiListenError(error, config);
    process.exit(1);
  });

  server.listen(config.port, config.host, () => {
    const address = server.address();
    const listeningPort = typeof address === 'object' && address ? address.port : config.port;
    logApiListenSuccess(config, listeningPort);
  });
}

if (process.argv[1]?.endsWith('apps/api/src/index.ts')) {
  startApiServer();
}
