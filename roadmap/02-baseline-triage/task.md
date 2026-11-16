> **Task:** 02 - Triage baseline evidence and sequence the next work.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `roadmap/capability-acceptance-matrix.md`, `roadmap/roadmap.md`, `docs/decisions/single-instance-extraction-inventory.md`, and the evidence record produced by task 01.

## Outcome and capability links

Turn observed baseline results into an actionable, prioritized backlog and an honest assessment of C01-C03. This is a planning and evidence task; it does not itself fix issues or accept capabilities.

## Work

1. Review the baseline evidence, including failed, skipped and unrun checks, local setup friction and pre-existing changes. Separate observed defects from missing evidence, expected extraction gaps, assumptions and questions. Do not invent causes or priorities unsupported by evidence.
2. For each actionable finding, record impact, affected capabilities, reproduction/evidence, dependency, proposed next action and whether it blocks subsequent work or only release acceptance. Flag tenant isolation, auction correctness, privacy, data loss and the AGENTS.md review stops explicitly. Identify an owner or reviewer only if actually assigned.
3. Recommend an ordered sequence of bounded tasks. Keep security/identity design review (task 03), the first journey plan (task 04), worker and SSE design, and later operational/release work appropriately dependent on the evidence. Distinguish work required to unblock local development from production gates. Keep paused settlement and unresolved SES behavior visible without expanding scope.
4. Prepare narrowly scoped follow-up task files only where the evidence supports them. Specify outcome, capability IDs, prerequisites, scope and exclusions, review stops, meaningful tests and evidence, and exit criteria. Order investigations before fixes where root cause is unknown; do not imply approval of high-risk changes.
5. Update the roadmap or matrix only to reflect substantiated planning and assessments, retaining the matrix acceptance criteria and recording evidence rather than treating a task completion as capability acceptance. Record open decision questions, including production isolation and recovery targets, without selecting them on the user's behalf.

## Completion and handoff

A dated triage record links task 01 evidence and clearly identifies blockers and the proposed next task. Update `docs/CURRENT_STATUS.md` to the next dependency-ready task, normally task 03 if baseline findings permit, and run `npm run docs:status-check`. If a blocker requires human review, document the concrete decision or evidence needed rather than treating time elapsed as approval.
