# Candidate schema and dependency inventory

Outcome: make the candidate transaction boundaries, schema relationships and lock dependencies
reviewable, and identify what is still needed to prove them. Read issue #9, the bid, closing and
database contracts, and the #4 and #8 reviews. Record proposals and blockers without treating them
as approved SQL or verified behavior.

Output: [initial inventory and lock graph](../../docs/evidence/009-transaction-schema-lock-graph/schema-lock-inventory.md).
Next: resolve its access and physical-schema dependencies with identity review #10 and develop the
actual SQL, privilege and constraint inventory before protocol approval.
