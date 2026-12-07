export function readConfig(env: NodeJS.ProcessEnv) {
  const databaseUrl = env.DATABASE_URL;
  const issuer = env.COGNITO_ISSUER;
  const clientId = env.COGNITO_CLIENT_ID;
  const hosts = env.TRUSTED_HOSTS;
  if (!databaseUrl || !issuer || !clientId?.trim() || !hosts)
    throw new Error('Missing API configuration');
  let db: URL;
  try {
    db = new URL(databaseUrl);
  } catch {
    throw new Error('Invalid database configuration');
  }
  if (
    !['postgres:', 'postgresql:'].includes(db.protocol) ||
    !db.hostname ||
    !db.username ||
    !db.pathname.slice(1)
  ) {
    throw new Error('Invalid database configuration');
  }
  if (!/^https:\/\/cognito-idp\.[a-z0-9-]+\.amazonaws\.com(?:\.cn)?\/[a-z0-9_-]+$/.test(issuer)) {
    throw new Error('Invalid Cognito issuer');
  }
  const trustedHosts = hosts.split(',').map((host) => host.trim().toLowerCase());
  if (trustedHosts.some((host) => !/^(?=.{1,253}$)[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?$/.test(host))) {
    throw new Error('Invalid trusted host');
  }
  const port = env.PORT === undefined ? 3000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
  return { databaseUrl, issuer, clientId, trustedHosts, port };
}
