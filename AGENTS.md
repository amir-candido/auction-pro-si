# AuctionPro agent instructions

AuctionPro is an auction web application with a separate provider-operated installation and database for each client. The target has no tenant model; existing tenant controls remain until reviewed replacements are in place. This extraction is not production-ready. See the [local development guide](docs/local-development.md) for a synthetic setup; do not use real customer data.

Use the Spec Kit workflow. Read [the constitution](.specify/memory/constitution.md) before work and follow the active feature's `spec.md`, `plan.md` and `tasks.md`. The current feature is [tenant-free installation transition](specs/001-tenant-free-transition/spec.md). Spec Kit tracks the active feature per checkout in `.specify/feature.json`; if absent, set `feature_directory` to `specs/001-tenant-free-transition` or use `SPECIFY_FEATURE_DIRECTORY`. Read supporting architecture and evidence selectively.

Do not read or modify documentation under `docs-site/` unless the user explicitly changes this instruction.

The constitution sets binding product, security, testing and operational rules. The canonical technical specifications are under `docs/architecture/`, with deployment direction in `docs/Architecture.md`. Feature artifacts define current work; reconcile durable changes into canonical documents after verification. Historical observations are in `docs/evidence/`; [release readiness](docs/release-readiness.md) records follow-on context, not an active task list.

Use Spec Kit skills for specifying, planning, tasks, implementation and convergence. Include tests required by the constitution even if a generated instruction describes tests as optional. Preserve existing uncommitted work. Run `npm run docs:status-check` after documentation changes. Do not perform deployed AWS verification without the explicit authorization and safeguards in the constitution.

Track material defects and their status in the active feature's existing `tasks.md`: distinguish observed behavior, proposed design, implemented fix and verified fix. A test-writing task or an approved direction does not resolve the defect. Record the fix commit, relevant regression test, commands, results and limitations before marking a defect verified; turn expected failures into ordinary passing tests and retain them for regression coverage. Report these stages and remaining known failures clearly in progress and handoff messages. Run the feature's documented readiness checks before claiming its outcome; a marker check alone does not establish that tests ran or passed.
