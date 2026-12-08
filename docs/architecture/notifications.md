# Notifications

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

#### Email and notification delivery

The owner approved the issue #14 notification design review; implementation and delivery
verification remain separate. The first proposed journey is registration approval. Its transaction
commits the approval, audit and one PostgreSQL outbox intent together, unique by event, purpose
and recipient. Failure to write the intent rolls back the decision; after commit, email failure
does not undo it. Send through a narrowly privileged SES worker outside the transaction. Other
required notification journeys retain their own audience, content and failure-handling decisions;
schedule-change email requirements remain open.

[Issue #21](https://github.com/amir-candido/auction-pro-si/issues/21) tracks that approval-email
and shared-outbox slice; no implementation or verification was recorded in its evidence folder.

A worker claims bounded work in a short transaction and sends afterward. Record claim identity so
a late worker cannot overwrite a later resolution. An expired in-flight claim or ambiguous SES
response is uncertain, not automatically resent: SES might have accepted it before a timeout or
crash. Retry with bounded backoff only when known not accepted, including SDK retry behavior.
Permanent or exhausted failures and uncertainty need staff attention. An authorized deliberate
resend warns of possible duplicates and is attributable and audited. SES acceptance is not inbox
delivery, and exactly-once delivery is not promised.

Expose pending, accepted by SES, and needs-attention work, distinguishing failed from uncertain.
The worker reads only required notice and recipient data and cannot modify auction or registration
decisions or bypass RLS. The proposed send-time use of the current verified address requires review
of address verification and identity changes; a delayed notice identifies its decision and points
to current application status. Exclude private notes. Staff follow-up permissions and address
handling remain to be settled for the first journey. Provider support sees opaque references and
safe categories, not recipient details or message bodies.

Alert a named operator to worker failure, pending age and failure or uncertainty. Before release,
demonstrate an authorized way to identify and follow up on required post-acceptance failures,
including suppression, bounces and complaints; aggregate monitoring alone does not identify each
affected recipient. A targeted feedback mechanism is deferred unless the manual process proves
insufficient. Review SES account and region access and quotas. Proposed 90-day pruning of accepted
delivery details requires retention review; preserve deduplication for as long as the originating
event can be replayed and retain unresolved work. Pause sends after restore and reconcile possible
already-sent and missing notices before resuming.

Use synthetic tests for transaction rollback, replay uniqueness, failure without reversing approval,
bounded retries, ambiguous sends, expired claims and late workers, address changes, staff and worker
privileges, safe logs and audited resend. Exercise SES and failure follow-up through the separately
authorized user-operated deployed process. No implementation or delivery tests ran in issue #14.

##### Manual SES failure follow-up

The owner accepted the issue #20 design direction and deferred its mailbox experiment and deployed
verification; issue #20 remains open. A restricted installation-specific feedback mailbox plus
account-level suppression inspection is a candidate manual path, not a demonstrated control.
Silence means unknown, not delivered. Bounce and complaint forwarding can be delayed, incomplete
or duplicated; account suppression is not a complete per-message feed, and global suppression
cannot be queried. Reject, rendering-failure and delivery events require other reviewed routes if
applicable. An SES delivery event indicates recipient mail-server acceptance, not inbox placement
or reading. Agree the required event coverage and release consequence for each journey.

The proposed correlation requires one recipient per message and a protected mapping from each
returned SES message ID to its internal notification attempt. Verify that actual feedback carries
the matching identifier; missing or redacted recipient information cannot be assumed available.
An ambiguous send without a returned ID remains unknown with an owner, deadline and escalation.
Unmatched or duplicate feedback must not be guessed into a notice or automatically resent.
Authorized mailbox readers can see sensitive feedback; hand off only an opaque installation-scoped
reference and controlled category to a protected staff interface with attributable disposition and
audit. Complaint handling, suppression changes, resend authority and retention require owner and
security review. Do not expose raw feedback, addresses or message bodies in general logs or evidence.

Before a limited synthetic mailbox experiment, approve account, region, non-root profile, sending
and forwarding configuration, mailbox access, retention, disposal and observation window. Verify
receipt, category and matching message ID; this does not prove staff follow-up or release readiness.
Before end-to-end acceptance, implement and test the protected correlation and staff/audit path;
agree event coverage, named operator and backup, workload, inspection cadence, backlog and
detection/follow-up targets, monitoring and escalation. Exercise unmatched, duplicate and delayed
feedback, no-feedback uncertainty, mailbox outage, suppression and applicable event routes. If a
required failure cannot be detected, correlated or acted on within agreed bounds, the affected
journey remains blocked pending a reviewed remedy. SES production access and quota remain separate
user-operated deployed checks. No experiment or verification has run.


