# 02: Deliver a versioned frontend tracer

**Status:** Local proposal. The number identifies this proposal, not a GitHub issue.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../specs/001-first-release/spec.md) and [handoff](../../handoff.md).

## Outcome

One existing preview served through S3 and CloudFront using the reviewed delivery path, with a version identifier and safe smoke check.

## Proposed tasks

1. Prepare infrastructure and the artifact pipeline.
2. Deploy to the synthetic integration environment.
3. Check the version and smoke test.
4. Document stopping and teardown.

## Acceptance outcome

The tested artifact and deployed version are identifiable and the documented smoke check passes. Deployed AWS operations remain user-operated by default.

## Blocked by

Proposal 1 and approval of the deployment design.
