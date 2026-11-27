#!/usr/bin/env node

// This is a marker check, not a substitute for running the database and API suites.
const fs = require('node:fs');
const ts = require('typescript');

const cases = [
  ['packages/db/tests/place-bid-function.test.js', 'bid waiting on a lot past its deadline is rejected'],
  ['packages/db/tests/place-bid-function.test.js', 'bid waiting on a proxy row past its deadline is rejected'],
  ['packages/db/tests/place-bid-function.test.js', 'bid waiting on a lot observes a committed user revocation'],
  ['packages/db/tests/lot-closing-functions.test.js', 'batch and direct close do not deadlock when an auction is locked first'],
  ['packages/db/tests/place-bid-function.test.js', 'close waiting on a pre-deadline bid rechecks the deadline and winner'],
  ['apps/api/tests/staff-tenant-context.test.ts', 'staff revocation waits after the modeled mutation authorization point'],
];

function inspect(source, filename, name) {
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const matches = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'test' &&
        node.arguments.length >= 2 && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === name) {
      matches.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (matches.length !== 1) return 'test missing, renamed, disabled, or duplicated';
  const args = matches[0].arguments;
  const callback = args[args.length - 1];
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return 'test callback missing';
  if (args.length > 2) {
    const options = args[1];
    if (!ts.isObjectLiteralExpression(options)) return 'test options cannot be inspected';
    for (const property of options.properties) {
      if (!ts.isPropertyAssignment(property) || !property.name ||
          (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name))) return 'test options cannot be inspected';
      if (['todo', 'skip'].includes(property.name.text) && property.initializer.kind !== ts.SyntaxKind.FalseKeyword) {
        return `marked ${property.name.text}`;
      }
    }
  }
  return null;
}

function run() {
  let failures = 0;
  for (const [file, name] of cases) {
    let reason;
    try { reason = inspect(fs.readFileSync(file, 'utf8'), file, name); }
    catch (error) { reason = `cannot read test: ${error.message}`; }
    if (reason) { console.error(`${file}: ${name}: ${reason}`); failures++; }
  }
  if (failures) {
    console.error(`${failures} transition regression test(s) require attention. Run the actual suites after resolving them.`);
    process.exitCode = 1;
  } else {
    console.log('Tracked transition tests are present and unmarked; run the actual suites to verify them.');
  }
}

if (require.main === module) run();
module.exports = { inspect };
