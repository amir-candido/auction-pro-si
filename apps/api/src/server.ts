import { readConfig } from './config.ts';
import { createRuntime } from './runtime.ts';

try {
  const config = readConfig(process.env);
  const runtime = await createRuntime(config);
  const server = runtime.app.listen(config.port, '127.0.0.1', () => {
    console.log(JSON.stringify({ event: 'api_listening', port: config.port }));
  });
  server.on('error', () => {
    console.error(JSON.stringify({ event: 'api_listen_failed' }));
    process.exitCode = 1;
    void runtime.close();
  });
  const shutdown = () => {
    server.close(() => {
      void runtime.close();
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
} catch {
  // Configuration and database errors may contain credentials; never log them.
  console.error(JSON.stringify({ event: 'api_startup_failed' }));
  process.exitCode = 1;
}
