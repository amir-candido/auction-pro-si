#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const documents = {
  'AGENTS.md': ['# AuctionPro agent instructions', '## Golden rules', '## Workflow', '## Current work and issue tracker', '## Testing', '## Stop conditions', '## Deployed AWS verification', '## Secret Safety'],
  'specs/002-first-release/spec.md': ['# First-release product specification'],
  'roadmap/restart-open-work.md': ['# Restart: open work and prior observations'],
  'docs/release-readiness.md': ['# First-release readiness'],
};
let failed = false;
for (const [file, required] of Object.entries(documents)) {
  if (!fs.existsSync(file)) {
    console.error(`${file}: missing file`);
    failed = true;
    continue;
  }
  const content = fs.readFileSync(file, 'utf8');
  for (const heading of required) {
    if (!content.includes(heading)) {
      console.error(`${file}: missing ${heading}`);
      failed = true;
    }
  }
  for (const match of content.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    const target = match[1];
    if (/^(?:https?:|mailto:)/.test(target)) continue;
    if (!fs.existsSync(path.resolve(path.dirname(file), target))) {
      console.error(`${file}: missing linked file ${target}`);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log('Workflow and release-readiness references: ok');
