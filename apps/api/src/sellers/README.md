# Staff seller HTTP interface

Staff requests use verified Cognito identity and current PostgreSQL staff authorization. Seller
records and notes are staff-only; public and bidder roles have no seller access.

`GET /staff/sellers` returns an array of objects with `id`, `name`, `contactPerson`, `email`,
`phone`, `mailingAddress` and `notes`. `POST /staff/sellers` accepts the same fields without `id`
and returns 201 with `{ "id": "uuid" }`. `PUT /staff/sellers/:id` accepts the same body and
returns `{ "updated": true }`. Name is a nonblank string; other fields are strings or null.
Bodies contain exactly those six fields. Missing or invalid identity is 401, inactive or unmapped
staff is 403, invalid input is 400, an unavailable seller edit is 409 and unexpected failure is 503.
Requests are limited to 64 KB. Error responses and logs do not include submitted seller details.

PostgreSQL maintains forced RLS. Staff reads are scoped to active staff; writes call narrowly
granted security-definer functions which lock the active actor and insert an audit event in the
same transaction. Seller audit records actor, seller, action and time. Runtime roles have no direct
audit access or table writes. The module does not expose deletion or a seller portal.
