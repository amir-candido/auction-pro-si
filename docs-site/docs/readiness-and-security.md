---
sidebar_position: 8
---

# Readiness, identity and private evidence

**Outcome:** explain why signing in is only the beginning of a bidding authorization decision. Read [identity and requests](./identity-requests.md) and [database isolation](./database-isolation.md) first.

Maya signs in. Her identity identifies a person; a bidder profile relates that person to the installation, and an auction registration relates the profile to this auction. The current profile is tenant-scoped; the target has no tenant model. These records are not interchangeable. The readiness decision also depends on auction rules and the registration's terms, approval, deposit or proof state, restrictions and winning-lot limit. Staff review may change readiness; a successful login alone does not.

**Implemented:** `apps/api/src/bidder-auth.ts`, `auction-registration.ts` and `bidder-readiness.ts` are entry points for investigating these separate responsibilities. Read their callers and `packages/db/tests/readiness-recalculation.test.js` to see the specific conditions tested. **Verified:** historical evidence links focused local synthetic identity evidence; it does not establish production session security or a complete bidder journey.

## A threat scenario

Lee changes a request to name Maya's registration. A valid login does not authorize Lee to read or modify it. Follow the bidder authorization and proof-upload paths and their tests; check how the server relates the authenticated identity to the registration. Currently, staff tenant selection is checked against active membership and applicable roles. In the target, active installation-wide staff access and the required permission remain necessary.

Proof can contain payment evidence. **Agreed direction:** private storage, limited upload and staff-view access, scoped keys and audit are required. The upload and review code and tests are in `apps/api/src/bidder-proof-upload.ts`, `staff-proof-review.ts` and `apps/api/tests/bidder-proof-upload.test.js`. Never use a real document, private URL or token in an exercise. **Open review:** private access, production host trust and sessions require their own security evidence; local synthetic identity does not prove them.

## Check understanding

**Maya has a profile but has not satisfied auction requirements. Can you infer she may bid?** No. The auction registration and current readiness must also be evaluated by the authoritative bid path.

**Does knowing a proof object's path grant access?** No. The intended access flow requires authorization; inspect the implementation and tests rather than treating an opaque path as security.

Checked against the working tree on 2026-11-17. See `docs/architecture/database-and-rls.md`, `docs/architecture/auction-rules.md` and the active feature and historical evidence for governing details and open checks.
