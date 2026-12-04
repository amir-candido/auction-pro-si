# Interface and privilege analysis - issue #9

2026-12-04. Candidate design for review, not executable SQL, an approved protocol or evidence of
working controls. Read [schema and lock inventory](schema-lock-inventory.md),
[replay review](../004-bid-replay-and-close-selection/bid-replay-review-2026-12-03.md),
[worker review](../004-bid-replay-and-close-selection/closing-worker-review-2026-12-03.md),
[database contract](../../architecture/database-and-rls.md) and the open
[identity issue #10](https://github.com/amir-candido/auction-pro-si/issues/10). This review gives
#10 specific coordination inputs; reading that issue does not complete or approve its review.

## Candidate interface boundaries

The names below describe operations, not approved database function signatures. Their result shapes
must avoid private data beyond each caller's authorized projection. The database and roles do not
exist yet, so the table states intended authority rather than measured effective privileges.

| Interface and intended caller | Input and required behavior | Authority and lock implications |
| --- | --- | --- |
| Establish verified request context; application | Server verifies Cognito issuer, pool, subject and token before passing identity; database maps immutable provider/pool/subject to local principal. Reject missing, mismatched or inactive identity. | Context is transaction-local; database current state governs access. Establish who is trusted to set it and how that trust is enforced. Never treat a body field or a freely settable context variable as proof of identity. |
| Submit bid; bidder application | Key, lot and maximum; principal comes from trusted context. Lock principal, claim key, then serialize a new decision on auction; reread authorization and decision state, commit decision and effects atomically. | Entry point needs only the permissions and RLS policies required by the operation. Its owner, nested functions and triggers must not silently bypass RLS. The claim's pre-auction path must be reviewed separately. |
| Read replay; bidder application | Original bidder/key after a conflict or authorized lookup. Use a fresh statement to authorize the original resource before comparing request data. Return original decision or ordinary denial; retrieve current snapshot through a separate authorization. | Global principal coordination and auction-specific statement snapshot implement the accepted ordering. Inspect conflict, error, timing and direct query paths for information disclosure. |
| Change global access; authorized staff | Target and requested status or role. Lock actor and target principals by immutable ID, strongest mode first, then check current actor authority and target state. Commit audit with change. | No auction lock or auction fan-out. Deny ability to change role records outside this path; verify foreign keys, policies and audit do not introduce a reverse dependency. |
| Change auction eligibility, schedule or withdrawal; authorized caller | Resource and requested change, optional expected version and required reason. Lock actor principal then auction; reread permission, ownership, current state and applicable schedule; commit state and required effects. | Permission matrix remains #11. Any global target access check or policy that locks target P after A must be examined; plain reads have snapshot semantics and cannot silently replace a required lock. |
| Select due candidates; close worker | Fixed due-candidate snapshot ordered by observed deadline, auction and lot; expose only identifiers and ordering fields. Selection conveys no claim. | Separate narrow authority from the application and close action. Snapshot materialization, memory/disk limits and paging are unresolved; do not assume a cursor over a changing query is equivalent to a fixed snapshot. |
| Close one candidate; close worker | Auction and lot identifiers. Acquire A, reread state and deadline, sample decision time, close only if still due; atomically write terminal state and required effects. | Each call can affect only one eligible lot in the stated auction and must not disclose bid, registration or proof details. Retry and unknown commit recheck durable state. |

## Trust and role design that must be resolved

1. **Context provenance.** A custom PostgreSQL setting can be set by a session permitted to issue
   SQL; `SET LOCAL` limits lifetime, not who may assert its value. If an application login can run
   arbitrary SQL and policies simply trust such a setting, it can impersonate another principal.
   The design must specify the trusted application/database boundary and direct database threat
   model, how an authenticated identity is bound to context, and what a compromised SQL-capable
   application role can do. Do not claim context alone enforces identity. #10 owns the resolution.
2. **RLS and privileged functions.** Determine login, function execution and object-owner roles,
   memberships, `PUBLIC` grants, `BYPASSRLS`, table ownership, FORCE RLS where applicable, and
   policies for every effective execution identity. `SECURITY DEFINER` changes effective identity;
   an owner can bypass RLS unless subject to an applicable control. FORCE RLS alone does not bind
   an end user to a trusted identity or constrain a superuser/BYPASSRLS role. A narrow function
   must still be constrained by reviewed policies and grants. Lock down search paths and object
   resolution; deny unintended direct DML and nested or alternate function access. Verify rather
   than assuming a particular implementation of these controls.
3. **Row locks require authority.** PostgreSQL locking reads have privilege and RLS implications;
   granting a caller enough table authority to obtain locks can also broaden its available actions.
   Review the exact SQL and effective role, including SELECT/UPDATE privileges and RLS policies,
   together rather than promising both arbitrary locking and no direct write access. The worker
   may need a narrowly scoped execution identity whose effective permissions are demonstrated.
4. **Connection reuse and pooling.** Set context inside each transaction and ensure all protected
   operations use that same transaction and connection. On commit, rollback, errors, timeout,
   cancellation and abandoned transactions, a subsequent borrower must see no previous identity.
   Specify behavior when context is absent or malformed and test the real pool and runtime role.
5. **Provisioning and lifecycle.** Define binding creation and recovery without allowing an
   unverified subject to attach to an existing principal. Keep provider, pool and subject intact;
   do not allow ordinary paths to delete/rekey principals or rebind historical identities. Review
   administrative and migration authority separately. #10 owns lifecycle and bootstrap details.

## Lock and snapshot traces for the concrete SQL review

`P` is principal, `K` request-key conflict and `A` auction. A row-lock arrow represents a possible
wait, not necessarily a conflict in every lock mode. Each candidate assumes READ COMMITTED and
fresh statements as described in the bid contract.

| Trace | Required ordering or hazard to verify |
| --- | --- |
| Bid B holds P, claims K, waits for A; suspension S requests B's P. | S waits until B commits or aborts; after S commits, a later protected action is denied. This preserves the accepted completion rule but makes revocation latency depend on the bid's lock and transaction budgets. S must not hold a resource B later needs while waiting. |
| Two identical bids | The unique claim may wait for the first transaction. On commit a subsequent statement authorizes the stored original resource before comparison; on rollback the waiter can claim. Ensure timeouts roll back the full transaction and cannot commit a partial claim. |
| Replay versus auction-specific access revocation | The replay's single protected authorization/read snapshot precedes or follows the revocation commit; a snapshot after commit denies when that access is revoked. A separate statement must not use an earlier authorization result to reveal data after a later check. Access predicates are open under #10/#11. |
| Close holds A and inserts winner/audit referencing bidder P; global suspension holds P | A foreign key's KEY SHARE on an immutable principal key is compatible with NO KEY UPDATE, but an UPDATE, DELETE, key change, cascade or trigger on P can wait in the reverse direction. Audit and outbox paths need the same scrutiny. |
| Two staff changes on different targets | Sort all principal IDs before taking any principal lock and use the strongest required mode on first acquisition. Actor equals target is one principal, not two lock acquisitions in inconsistent modes. Audit/role uniqueness and policy subqueries still need review. |
| Effect uniqueness or deferred checks | A unique index can wait on an uncommitted competing insert; a deferred foreign key or constraint trigger can wait at commit. Enumerate every producer and require a consistent order or prove no cycle with P, K and A. No implicit edge is cleared merely because an effect is transactional. |
| Candidate selection and close | Selection is advisory. After selection, bid extension, postponement or withdrawal may win A; the closer rereads and produces no terminal effect if no longer eligible. Concurrent closers serialize and only one commits the logical terminal effects. |

For every eventual statement, inventory SQL command and effective role, explicit lock mode, RLS
predicate and policy functions, referenced unique indexes, foreign keys and actions, trigger and
deferred work, and possible waits. Check the resulting graph, including retry/error paths, before
calling it complete. No actual statements or database catalogue are available for this analysis.

## Verification and coordination

At the database seam, test intended roles with their actual memberships and function owners: direct
reads and writes, unrelated and indirect function calls, alternate search paths, absent/forged
context according to the chosen threat model, and RLS for both allowed and denied principals.
Reuse connections across commit, rollback and error. At the API seam, use synthetic verified and
invalid identities, cross-pool subjects, inactive users and cross-bidder requests. With independent
sessions and barriers force each trace above and assert exact results, effects and transaction
outcomes. Include cancellation, lock timeouts and unknown commit acknowledgements. Role tests must
exercise effective privileges, not inspect grants alone.

Carry the context provenance, trusted setting mechanism, provisioning, role/owner and replay
access predicates to #10; carry the staff decision matrix to #11. Worker projection, authority and
snapshot construction remain implementation blockers for the closing slice. Full physical SQL,
constraint and privilege inventory and workload targets remain open under #9. No database,
security, concurrency or capacity tests ran for this review.
