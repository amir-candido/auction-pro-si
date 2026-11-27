#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const documents = {
  'AGENTS.md': ['# AuctionPro agent instructions'],
  '.specify/memory/constitution.md': ['# AuctionPro Constitution', '# 19. High-Risk Areas and Stop Conditions'],
  'docs/release-readiness.md': ['# First-release readiness'],
};
let failed = false;
const agents = fs.readFileSync('AGENTS.md', 'utf8');
const activeFeature = agents.match(/\]\((specs\/[^)]+\/spec\.md)\)/);
if (!activeFeature) {
  console.error('AGENTS.md: missing active feature specification link');
  failed = true;
} else {
  const dir = path.dirname(activeFeature[1]);
  for (const name of ['spec.md', 'plan.md', 'tasks.md']) {
    documents[path.join(dir, name)] = ['# '];
  }
}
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
console.log('Spec Kit workflow and release-readiness reference: ok');
