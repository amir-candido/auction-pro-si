#!/usr/bin/env node

const { assertDisposableDevTestEnvironment } = require('./db-dev-guard');

const testSuite = process.argv[2];

try {
  assertDisposableDevTestEnvironment(testSuite);
} catch (error) {
  console.error(`Disposable-dev test guard failed: ${error.message}`);
  process.exitCode = 1;
}
