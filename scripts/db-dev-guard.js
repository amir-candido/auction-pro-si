const expectedConfirmation = 'I_UNDERSTAND_THIS_IS_DEV';
const { URL } = require('node:url');

function parsePostgresUrl(connectionString, variableName) {
  if (!connectionString) {
    throw new Error(`Set ${variableName} before running this dev database command.`);
  }

  let parsed;

  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error(`${variableName} must be a valid PostgreSQL connection URL.`);
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error(`${variableName} must use a postgres:// or postgresql:// URL.`);
  }

  return parsed;
}

function assertDevEnvironment() {
  if (process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production') {
    throw new Error('Refusing to run a dev database command in a production environment.');
  }

  if (process.env.APP_ENV !== 'dev') {
    throw new Error('Set APP_ENV=dev before running this dev database command.');
  }

  if (process.env.AUCTIONPRO_ENVIRONMENT && process.env.AUCTIONPRO_ENVIRONMENT !== 'dev') {
    throw new Error('AUCTIONPRO_ENVIRONMENT must be dev for this dev database command.');
  }

  if (process.env.AUCTIONPRO_DEV_DB_CONFIRM !== expectedConfirmation) {
    throw new Error(
      `Set AUCTIONPRO_DEV_DB_CONFIRM=${expectedConfirmation} to acknowledge the dev database target.`,
    );
  }
}

function assertNoProductionSignals(parsed, variableName) {
  const inspected = [
    parsed.hostname,
    parsed.pathname,
    parsed.username,
    process.env.AUCTIONPRO_ENVIRONMENT || '',
  ].join(' ');

  if (/\bprod(uction)?\b/i.test(inspected)) {
    throw new Error(`${variableName} appears to target production; refusing to continue.`);
  }
}

function assertDevDatabaseTarget(options) {
  const { connectionString, requiredDatabase = 'auctionpro', requiredUser, variableName } = options;
  assertDevEnvironment();

  const parsed = parsePostgresUrl(connectionString, variableName);
  assertNoProductionSignals(parsed, variableName);

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));

  if (databaseName !== requiredDatabase) {
    throw new Error(`${variableName} must target the ${requiredDatabase} database.`);
  }

  if (requiredUser && decodeURIComponent(parsed.username) !== requiredUser) {
    throw new Error(`${variableName} must connect as ${requiredUser}.`);
  }

  return parsed;
}

const disposableDevTestTargets = {
  api: [
    ['MIGRATOR_DATABASE_URL', 'auctionpro_migrator'],
    ['DATABASE_URL', 'auctionpro_app'],
    ['API_DATABASE_URL', 'auctionpro_app'],
  ],
  db: [
    ['DB_ADMIN_URL', null],
    ['MIGRATOR_DATABASE_URL', 'auctionpro_migrator'],
    ['DATABASE_URL', 'auctionpro_app'],
    ['API_DATABASE_URL', 'auctionpro_app'],
    ['WORKER_DATABASE_URL', 'auctionpro_worker'],
  ],
};

function assertDisposableDevTestEnvironment(testSuite) {
  const targets = disposableDevTestTargets[testSuite];

  if (!targets) {
    throw new Error(`Unsupported disposable-dev test suite: ${testSuite}.`);
  }

  for (const [variableName, requiredUser] of targets) {
    const parsed = assertDevDatabaseTarget({
      connectionString: process.env[variableName],
      requiredUser,
      variableName,
    });

    if (parsed.hostname !== '127.0.0.1' || parsed.port !== '15432') {
      throw new Error(`${variableName} must use the disposable-dev SSM tunnel at 127.0.0.1:15432.`);
    }
  }
}

module.exports = {
  assertDisposableDevTestEnvironment,
  assertDevDatabaseTarget,
  expectedConfirmation,
};
