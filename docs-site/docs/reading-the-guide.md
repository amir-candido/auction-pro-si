---
sidebar_position: 2
---

# How to read this guide

AuctionPro has product decisions, specifications, code, tests and release checks. These are related but answer different questions. A lesson will link to its sources and use the following terms at the point of each claim:

- **Agreed direction:** a decision has been recorded, but its detailed implementation or review may still be open.
- **Proposed or open review:** a candidate or unresolved question needs review before it can be treated as an approved design.
- **Implemented:** code exists for the described behavior. That alone does not establish that it works correctly in every environment.
- **Verified:** a named check was observed in a particular environment. Its scope and any skipped checks matter.
- **Accepted:** an authorized reviewer has explicitly accepted the relevant evidence for the stated scope.

A single feature can have more than one of these statuses. When in doubt, consult the repository's `specs/001-tenant-free-transition/spec.md`, the status and precedence section of `docs/Architecture.md`, the relevant subject specification, and the implementation and tests. Do not infer acceptance from a specification or a passing test.

The learning path begins with the auction journey and request flows, then covers database correctness and data protection, AWS and operations, and finally local exercises. Tenant isolation examples describe the current legacy implementation; the approved target removes the tenant model. Each lesson includes examples, code trails, failure cases and questions to test your understanding.
