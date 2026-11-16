#!/usr/bin/env node

const fs = require('node:fs');

const statusPath = 'docs/CURRENT_STATUS.md';
const status = fs.readFileSync(statusPath, 'utf8');

const allowedDocRefs = new Set(['AGENTS.md', 'docs/CURRENT_STATUS.md']);

const nextTaskMatch = status.match(/## Next Task File\s+```text\s+([^`]+?)\s+```/s);

if (!nextTaskMatch) {
  console.error(`${statusPath}: missing "Next Task File" code block.`);
  process.exit(1);
}

const nextTask = nextTaskMatch[1].trim();

if (!/^roadmap\/[a-z0-9]+(?:-[a-z0-9]+)*\/task\.md$/.test(nextTask)) {
  console.error(`${statusPath}: next task must point to roadmap/<task-name>/task.md.`);
  process.exit(1);
}

allowedDocRefs.add(nextTask);

if (!fs.existsSync(nextTask)) {
  console.error(`${statusPath}: next task file does not exist: ${nextTask}`);
  process.exit(1);
}

const nextTaskContents = fs.readFileSync(nextTask, 'utf8');

if (!/^> \*\*Task:\*\*/m.test(nextTaskContents)) {
  console.error(`${nextTask}: missing dispatch header with a Task field.`);
  process.exit(1);
}

if (!/^> \*\*Required reads:\*\*/m.test(nextTaskContents)) {
  console.error(`${nextTask}: missing dispatch header with a Required reads field.`);
  process.exit(1);
}

const markdownRefs = [...status.matchAll(/`([^`]+\.(?:md|MD))`/g)].map((match) => match[1]);

const linkRefs = [...status.matchAll(/\]\(([^)]+\.(?:md|MD))\)/g)].map((match) => match[1]);

const codeBlockRefs = [...status.matchAll(/^[^\S\r\n]*([A-Za-z0-9_./ -]+\.md)$/gim)].map((match) =>
  match[1].trim(),
);

const refs = new Set([...markdownRefs, ...linkRefs, ...codeBlockRefs]);
const violations = [...refs].filter((ref) => !allowedDocRefs.has(ref)).sort();

if (violations.length > 0) {
  console.error(`${statusPath}: task-specific reads belong in the task file, not CURRENT_STATUS.`);
  for (const violation of violations) {
    console.error(`- ${violation}`);
  }
  process.exit(1);
}

const lineCount = status.trimEnd().split(/\r?\n/).length;
const maxLines = 120;

if (lineCount > maxLines) {
  console.error(`${statusPath}: ${lineCount} lines exceeds ${maxLines}.`);
  process.exit(1);
}

console.log(`${statusPath}: ok`);
