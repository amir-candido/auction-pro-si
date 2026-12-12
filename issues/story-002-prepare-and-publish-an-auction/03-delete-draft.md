# Delete an auction draft - v1

An active staff member can permanently delete a saved draft from its editor. The action requires
confirmation explaining that both the draft and its publication audit history will be removed.
The owner explicitly approved this exception to audit retention on 2026-12-09.

- Only a current, never-published draft can be deleted; the expected version must match.
- Published auctions and related records remain protected. A draft with related records cannot be
  deleted; the entire attempt, including audit removal, rolls back.
- A successful delete returns staff to the refreshed auction list. A failed refresh remains visible.
- Current staff authorization, forced RLS and restricted function access remain in force; runtime
  roles have no direct table-delete permission.
- Check the authenticated HTTP and database function/privilege boundaries, including a concurrent
  publish, and the staff client. Browser confirmation and navigation need synthetic verification.

This is one vertical slice, with no additional implementation tickets identified. The task is local;
tracker publication has not been requested.

[Local evidence](../../docs/evidence/delete-auction-draft/local-verification.md).
