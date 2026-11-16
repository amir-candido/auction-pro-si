> **Task:** 06 - Implement the reviewed synthetic browser identity slice.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-15-browser-session-design.md`, `docs/evidence/2026-11-15-identity-isolation-review.md`, `docs/evidence/2026-11-15-first-journey-plan.md`. Inspect the actual code, tests and dependency documentation surgically.

## Preconditions and stop

The session design is a recommendation, not approved. Obtain explicit review of the selected session/origin design, token lifetimes, residual revocation window, dependency and bounded implementation before changing auth or other high-risk boundaries. User acceptance of earlier general identity proposals did not select among alternatives. If review has not happened, prepare a concrete review and stop; do not implement. Production proxy/infrastructure and AWS verification require their own review and authorization. No real client data or shared dev fixtures.

## Outcome and bounded scope

In an isolated synthetic environment, staff and bidder can each sign in to their actual browser app using the reviewed authorization-code + PKCE flow, establish an API-authenticated session and sign out. Advance C02/C04 only; this does not implement registration, bids, SSE, production infrastructure or accept capabilities. Preserve prototype/demo isolation and existing tenant, identity, roles, RLS and transaction checks. Existing bid/close code is out of scope.

After approval: evaluate and pin the reviewed maintained OIDC dependency, explicitly configure in-memory token storage and redirect-only state storage; connect each app's independently configured issuer/client/callback and access-token API client; add a safe local synthetic issuer/test strategy. Do not introduce public URLs, token persistence or client secrets. Provide safe expired, unavailable and sign-out states. Exact files, tests and compatibility must be reviewed before changes. If route exposure, auth middleware, role grants, schema, infrastructure or another hard stop must change, obtain the relevant review before making that change.

## Verification and exit

Cover callback state/nonce/PKCE, replay, wrong issuer/client/token use, expiry, refresh/rotation failure, logout, blocked storage and provider unavailability; inspect browser history/storage/logs for sensitive material. Exercise staff membership removal, wrong tenant and bidder cross-user cases through applicable protected routes; verify session isolation and transaction context reset. Use actual browser and synthetic issuer; label bypass and mocked issuer evidence honestly. Record failures/skips, no AWS commands by default, and distinguish real Cognito/proxy evidence as separately pending. Run applicable builds/tests and `npm run docs:status-check`, update the handoff and propose a commit message.
