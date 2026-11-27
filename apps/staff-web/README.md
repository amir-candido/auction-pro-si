# Staff Web Auth Shell

This is the minimal Slice 2 staff authentication shell.

The approved target is one installation per client without a tenant model. Tenant selection below
describes the existing shell; keep its controls until the replacement identity flow is verified.

It supports:

- Cognito Hosted UI login/logout URL generation;
- local/test-only bearer token entry for approved dev testing;
- loading the current staff user through `GET /staff/me`;
- loading authorized tenant choices through `GET /staff/tenants`;
- explicit selected tenant state and dev/product client-side tenant ID persistence;
- in-memory authenticated/unauthenticated/loading/error state.

The Hosted UI callback is intentionally a documented placeholder for now. A future frontend task must
add authorization-code callback handling with PKCE before browser tokens are persisted or reused.

Required runtime values for Hosted UI mode:

```text
STAFF_WEB_API_BASE_URL
STAFF_WEB_LOGIN_REDIRECT_URI
STAFF_WEB_LOGOUT_REDIRECT_URI
STAFF_COGNITO_APP_CLIENT_ID
STAFF_COGNITO_HOSTED_UI_BASE_URL
STAFF_COGNITO_ISSUER
STAFF_COGNITO_USER_POOL_ID
```

The shell must not display token contents or store tokens in local storage. The selected tenant
helper stores only a tenant ID, keyed by environment and staff user ID, and restores it only after it
matches the latest server-authorized tenant list.

## Authenticated auction list

To run the authenticated staff app locally, set `VITE_APP_ENV=dev` and
`VITE_STAFF_WEB_API_BASE_URL` to the staff API URL before starting Vite. Sign in using an
authorized staff bearer token, select an authorized tenant, and choose **Auctions**. The list and
auction details use the existing staff API. Switching tenants clears the selected auction. The
Hosted UI callback remains unfinished, and the API must be available for these views.

## Local UI prototype

Run `npm run dev --prefix apps/staff-web` and open the displayed local URL. In the default
local development environment, `/` shows the Cloudscape prototype without authentication.
The preview uses illustrative data only; it does not log in, call APIs, or save changes.
Non-local environments and production builds continue to use the authenticated staff application.

The prototype is implemented in `src/prototype.tsx` and `src/prototype.css`. It also has a
standalone development entry at `/prototype.html`. It defaults to dark mode; the light/dark icon
at the right of the header switches modes for the current page session. Navigation and filters are
in memory and reset on refresh. The sample dates, counts, and records are illustrative, and tables
may show only a subset of the records represented by dashboard counts.

### Screens and navigation

- **Overview:** sample metrics, review links, a closing-auction summary, and an auction table.
- **Auctions:** a searchable list. Select an auction to open its workspace, with the selected
  auction named in the page header and breadcrumb.
- **Auction workspace:** Overview, Lots, Bidders, Bids & activity, Settlement, and Settings tabs.
  The overview shows sample auction information and links to its lots and registrations. The
  Lots and Bidders tabs provide searchable sample tables. The other three tabs are placeholders.
- **Lot detail:** select a lot title from the Lots tab to see Details, Bidding, and Activity tabs.
  The detail view identifies finalizing lots as awaiting a final outcome. Individual bid history and
  activity are placeholders.
- **Review queue:** Registrations and Payment proofs show cross-auction sample lists. Select a
  bidder to open a registration detail view showing the auction, readiness, and proof status, with Registration,
  Payment proof, and Activity tabs. Document viewing, review actions, and history are placeholders. The auction's Bidders tab opens the same view.
- **Bidders, Reports & audit, and Settings:** global navigation placeholders for future UI work.

The preview contains no working create, edit, approval, proof-viewing, bidding, or settlement
operations. Search filters the sample rows only. Navigation uses component state rather than
addressable routes, and returning to a list or refreshing may reset its context. This is a design
prototype, not a demonstration of tenant authorization, auction state, or production readiness.

### Verification and remaining work

The prototype still needs browser visual and click-through verification, including responsive layouts
and both color modes. Consult `docs/evidence/2026-11-20-connected-journey.md` and the active feature for current verification status.

Next, review the prototype in a browser and continue the staff screens one workflow at a time.
Connecting real data or implementing staff actions requires the appropriate product, authorization,
tenant-isolation, and high-risk review boundaries described in `AGENTS.md`.
