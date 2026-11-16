const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');

    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed
      .slice(separatorIndex + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function shouldLoadExampleEnv() {
  return process.env.NODE_ENV !== 'production' && process.env.APP_ENV !== 'production';
}

function loadDotEnv() {
  loadEnvFile(path.join(repoRoot, '.env'));

  if (shouldLoadExampleEnv()) {
    loadEnvFile(path.join(repoRoot, '.env.example'));
  }
}

module.exports = { loadDotEnv };
