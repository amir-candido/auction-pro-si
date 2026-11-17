#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const roadmapPath = 'roadmap/roadmap.md';
const roadmap = fs.readFileSync(roadmapPath, 'utf8');
const required = ['## Current work', '## Status guide', '## Milestone 1', '## Working on this roadmap'];
let failed = false;
for (const heading of required) {
  if (!roadmap.includes(heading)) {
    console.error(`${roadmapPath}: missing ${heading}`);
    failed = true;
  }
}
for (const match of roadmap.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
  const target = match[1];
  if (/^(?:https?:|mailto:)/.test(target)) continue;
  if (!fs.existsSync(path.resolve(path.dirname(roadmapPath), target))) {
    console.error(`${roadmapPath}: missing linked file ${target}`);
    failed = true;
  }
}
if (failed) process.exit(1);
console.log(`${roadmapPath}: ok`);
