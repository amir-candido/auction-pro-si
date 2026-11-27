---
sidebar_position: 4.5
---

# Which application am I looking at?

**Outcome:** distinguish an illustrative screen from a connected application and describe what a local test can establish. Read [the repository tour](./repository-tour.md) first.

The same label on a screen can appear in different modes. Before reporting a result, identify the entry point, data source, environment and action actually exercised.

| Surface | What the repository describes | What it does not establish |
| --- | --- | --- |
| Bidder sample-data mode | Default local catalogue and simulated registration and bidding; example state is in memory. | A durable registration, accepted database bid or production identity. |
| Bidder API mode | A local public catalogue can read from a separately configured API; the lot page has explicit refresh. | A complete authenticated bidding journey or live-update guarantee. |
| Staff local prototype | Illustrative unauthenticated UI with in-memory navigation and sample data. | An authorized staff action or persisted change. |
| Authenticated staff app | Staff identity and selected tenant paths, with connected auction and read-only lot views. | Complete screen wiring, browser acceptance or finished production session security. |

**Implemented code trail, checked 2026-11-17:** `apps/bidder-web/src/ui/main.tsx` selects its data source using `VITE_BIDDER_DATA_SOURCE`, and connects the lot refresh controller to the lot view. `apps/staff-web/src/main.tsx` selects the local prototype under its development conditions; `apps/staff-web/src/auctions.tsx` and `lots.tsx` contain connected views. Consult `apps/bidder-web/README.md`, `apps/staff-web/README.md` and the active feature and historical evidence before running either app or describing its capabilities. The API has registration and bid code, but its existence does not imply that the current bidder UI calls it.

## A synthetic observation

A developer clicks “submit registration” in sample mode and sees approval. That demonstrates a UI simulation in that session. It does not prove a database registration, review, deposit check or permission to bid. In local demo account mode, fictional credentials are stored in the browser's local storage as described in the bidder README; use unique dummy values only and remove that site's browser data afterward. Do not reuse any real password.

**Check:** a staff prototype shows a lot as sold. Has a database close transaction been verified? No. **If API mode shows a catalogue, has the full bid journey been accepted?** No; identify the actual connected request and evidence for every later step.

Local synthetic authentication is not Cognito or production session verification. Browser checks and the connected journey remain open in the active feature and historical evidence.
