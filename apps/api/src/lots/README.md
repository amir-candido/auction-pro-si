# Draft lot HTTP and database interface

This working-tree interface serves active staff managing lots of a saved draft auction. The
staff token is verified before an identity-scoped database transaction; PostgreSQL checks the
current staff account. It does not provide public or published-auction lot access.

| Operation | Request | Success |
| --- | --- | --- |
| `GET /staff/auctions/:auctionId/lots` | Staff token | 200, lots in number order |
| `POST /staff/auctions/:auctionId/lots` | Lot details | 201, `{ id, number }` |
| `PUT /staff/auctions/:auctionId/lots/:lotId` | Lot details and `version` | 200, `{ version }` |

Lot details are `{ title, description, openingBidCents, incrementCents }`: title is a
non-blank string, description is a string or null, and amounts are non-negative decimal integer
strings in the auction currency's hundredth. Increment must be positive. Values must fit a
PostgreSQL bigint. Edit includes the positive integer version returned by listing. A list row
contains `id`, `number`, `version`, `title`, `description`, `openingBidCents`, and
`incrementCents`; amounts are strings. The body must contain exactly the documented keys.
Creation requires saved auction bid defaults. The staff form starts with those defaults, and
staff may change either amount before saving. The database stores the submitted amounts under
the auction lock. Editing a lot can also change its amounts independently of the defaults.

Malformed requests receive 400, invalid or missing credentials 401, inactive or unmapped staff
403, and a stale version or unavailable draft or lot 409. Unexpected failures receive 503.
Database error details are not exposed. A conflict requires reloading current auction and lot data
before editing. A create has no idempotency key: after an unknown outcome, reload before deciding
whether to retry. The interface does not automatically replay writes.

The database functions `create_draft_lot`, `list_draft_lots`, and `edit_draft_lot` are the
staff runtime's narrow interfaces. They check current staff and saved draft state; writes lock
the auction, allocate or update the lot, and insert an attributed audit event atomically. The
lot version rejects stale updates. Runtime roles have no direct lot or lot-audit access. Audit
events are retained with the lot; no runtime audit read or modification interface is provided
in this slice. The related-record protection prevents deleting a draft containing lots.
