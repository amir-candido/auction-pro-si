# Bid replay authorization review - 2026-12-03

Status: two access decisions accepted; detailed design remains proposed, not an approved protocol,
implementation, or test result. See the [decision record](../../architecture/decisions.md#bid-replay-access---2026-12-03).
This reviews task 01 of the local draft, not the closing-worker contract or all of issue #4.
The API and database are being rebuilt; no schema or effective privileges are available to verify.

## Existing requirements

The [bid contract](../../architecture/bid-transaction.md) and
[decisions](../../architecture/decisions.md#architecture-critique-interview-decisions---2026-11-30)
require a currently authorized identical retry to return the retained original decision without
repeating effects, even after closing. A changed lot or amount conflicts only after authorization
against the original resource. Denial must not disclose or overwrite the stored decision. Current
lot state is a separately authorized snapshot and can be newer than the decision. A bidder's key
is scoped to that bidder within the installation, and retained decisions do not expire.

## Candidate protected read

1. Authenticate the verified provider, pool and subject, establish transaction-local context, and
   check the active local principal. Do not take identity from the request body.
2. Claim the bidder-scoped request key in the business transaction. After a conflict, use a fresh
   READ COMMITTED statement to find the original resource through an RLS-protected, narrowly
   granted database interface. Evaluate current access and ownership against that resource before
   revealing the stored decision, whether the payload matches, or whether a record exists.
3. Make the access check and its decision a single protected database operation. It must observe
   committed auction-specific access changes in a coherent statement snapshot. A revocation that
   commits before that snapshot denies the read; a read already authorized may finish under the
   existing read-revocation rule. This is a candidate statement-level seam, not a proven SQL policy.
4. Only after authorization, compare canonical original lot and maximum in CAD cents. A match
   returns the stored outcome; a mismatch returns a conflict. Denial uses the ordinary access
   response regardless of a record's existence. The separately fetched current snapshot requires
   its own authorization; denial of that snapshot does not disclose it.

The candidate must be reviewed against the eventual definitions of auction-specific access and
the exact behavior of the claim, RLS policies and function privileges. In particular, an insert
conflict, timing, error, response shape or alternate direct query must not become an existence
oracle. A statement snapshot alone does not prove the behavior of all calls or revoke paths.
The interaction with the proposed principal lock and the complete lock graph is unverified.

## Concurrent and uncertain outcomes

Concurrent retries wait for the first transaction where practical. After commit they reauthorize
against the stored resource; after rollback a contender may claim and decide afresh. A timeout,
connection loss or lost commit acknowledgement leaves the outcome unresolved: retry or check
using the same key, and never display an unconfirmed decision as final. Wait budgets, error mapping
and endpoint response details remain open. No claim may commit without its complete decision.

## Review decisions and test seams

- The owner approved continued access to one's own historical decision despite registration
  rejection, suspension or bidding ineligibility, and approved the protected-read ordering above.
  Define any other auction-specific access restrictions in the future access matrix. Global
  principal changes must also follow the ultimately reviewed coordination protocol.
- The review's access cases are: an authenticated active owner may read their own retained
  decision even after close or bidding ineligibility; a disabled account or caller without the
  required current access is denied; a different bidder cannot read it. A changed request does
  not grant access to another resource. Other restrictions are not defined by the current
  decisions and must not be invented here. Ordinary error handling must avoid revealing a stored
  decision to an unauthorized caller; the eventual endpoint and policy need security testing.
- With actual runtime roles and RLS, test own versus another bidder's key, changed lot and amount,
  nonexistent keys and denial paths, including direct access and indistinguishable outward errors.
  Force both orders of auction-specific and global revocation against replay in independent
  PostgreSQL sessions; verify the chosen ordering. Test authorization of the independent snapshot.
- Force identical concurrent retries, rollback then claim, changed payload, wait timeout and lost
  acknowledgement. Assert one committed decision, no duplicate audit or notification effects,
  correct conflict or unresolved response, and unchanged stored records on denial.
- Review effective grants, function ownership, policy predicates, triggers, unique constraints and
  implicit locks together with the complete SQL lock graph before implementation approval.

## Workflow trial and limitations

The task file identifies a focused outcome and relevant architecture reads. The router links the
tracker and distinguishes draft work from authorization. The task does not reproduce the issue's
acceptance criteria, deliberately relying on the tracker. On 2026-12-03,
`gh issue view 4 --repo amir-candido/auction-pro-si --json title,state,body,url` failed because
`api.github.com` was unreachable in the sandbox. A subsequent read with approved network access
succeeded: issue #4 was open and had no listed blocker. Its criteria cover replay, worker selection,
interactions, synthetic-data test seams and review outcomes. This task addresses the replay portion;
worker selection and the combined review remain outstanding. No tracker write was made. No
PostgreSQL, concurrency or security tests ran: this is a documentation and design review, not
evidence of implemented behavior.
