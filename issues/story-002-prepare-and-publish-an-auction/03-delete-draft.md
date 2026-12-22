# Delete an auction draft - v1

An active staff member can permanently delete a saved draft from its editor. The action requires
confirmation explaining that both the draft and its publication audit history will be removed.
The owner explicitly approved this exception to audit retention on 2026-12-09.

- Only a current, never-published draft can be deleted; the expected version must match.
- The owner approved deleting the never-published draft's lots, photos, registrations and related
  auction and lot audit history. Published auctions remain protected. Unknown related records still
  prevent deletion and roll back the entire transaction. Image files are removed after commit on a
  best-effort basis; reconciliation remains a follow-up.
- A successful delete returns staff to the refreshed auction list. A failed refresh remains visible.
- Current staff authorization, forced RLS and restricted function access remain in force; runtime
  roles have no direct table-delete permission.
- Check the authenticated HTTP and database function/privilege boundaries, including a concurrent
  publish, and the staff client. Browser confirmation and navigation need synthetic verification.

This is one vertical slice, with no additional implementation tickets identified. The task is local;
tracker publication has not been requested.

[Local evidence](../../docs/evidence/delete-auction-draft/local-verification.md).
