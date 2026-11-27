# Implementation Plan: Tenant-free installation transition

## Approach

Use the existing TypeScript applications and PostgreSQL migration chain. Preserve existing protections while examining and implementing replacements in bounded increments. The constitution and canonical architecture remain binding. Existing code and database are the source of observed behavior; proposals are not evidence of protection.

## Sequence

1. Develop and review the agreed auction-wide transaction advisory lock direction for both closing modes; reproduce relevant lock schedules on the synthetic baseline. Complete and review the lock graph, revocation, post-lock deadline and retry protocol, and measure contention. Track auctioneer selection and bidder visibility as first-release dependencies.
2. Complete the effective caller and intended privilege manifest, including indirect and worker entry points, and review context, policies, staff projections, revocation and audit fields.
3. Design and implement installation-wide authorization and ownership controls, with focused tests before retiring tenant-dependent controls.
4. Append reviewed schema/function transitions and adapt bid, close, audit, outbox and worker boundaries; verify migrations, permissions and transaction concurrency.
5. Adapt applications, configuration, fixtures and operations. Exercise connected journeys using synthetic data.
6. Record security, transaction and operations review findings and verification evidence, reconcile durable architecture and assess completion. Agent review is permitted; preserve the constitution’s stop conditions and separate human release acceptance. Existing development data need not be preserved; operational recovery for future installations remains separate.

## Verification

Use focused authorization, RLS, privilege, audit, bid/close and concurrency tests; fresh build checks; and relevant application tests. Record actual commands and outcomes in tasks or linked evidence. `npm run docs:status-check` validates the workflow handoff. Deployed AWS checks remain user-operated by default.

## Current state

Migrations 001–074 were applied to a synthetic PostgreSQL 16 baseline and checksums and selected privileges inspected, as recorded in the linked design. Full expected manifest, complete protocol review and implementation verification are outstanding. Review [the historical lock review](../../docs/evidence/2026-11-25-postgresql-lock-review.md) and [source evidence](../../docs/architecture/database-and-rls.md#source-baseline-evidence-and-shared-lock-review-2026-11-25) before implementation.

## First-release work beyond this transition

The product owner decided on 2026-11-26 that invoicing, payment collection, seller settlement and
staggered scheduling are required for the first release. Plan staggered scheduling early enough to
inform the bid/close protocol and capacity review. Complete this transition before financial
implementation; separately specify and assess the financial workflows and existing paused work.
Payment collection method and automatic capture remain separate decisions. These capabilities require
implementation, verification and release acceptance and are not added to this transition’s scope.
