# Bidder Web

Local public catalogue prototype: browse auctions, open an auction, and view a lot. The default data is explicitly labelled sample data and needs no backend. Registration and bidding are simulated in sample-data mode only.

From the repository root:

```sh
npm run dev --prefix apps/bidder-web
```

Open the URL printed by Vite (normally http://localhost:5174). For the local public API, run the API separately and start Vite with `VITE_BIDDER_DATA_SOURCE=api`. Vite proxies `/public` to `http://127.0.0.1:3000`; set `VITE_BIDDER_PUBLIC_HOST` to the local tenant hostname if the default `tenant-a.auction-pro.test` is unsuitable. API mode requires a configured local API and published catalogue data. The lot page uses an explicit refresh; it warns when refresh fails and does not update automatically. The local host override is only sent in local/test mode.

Run `npm run build --prefix apps/bidder-web` for a production build check. This local prototype is not a deployment or an authenticated bidding client.

The Log in and Sign up pages offer local demo bidder accounts when the Vite development server is accessed through localhost. Create an account with a fictional email and a unique dummy password, then use those details to log in. Both are stored in plain text in this origin's browser local storage under `auctionpro.demo.accounts.v1`; clear that key or the site's browser data to remove them. The signed-in state is in memory and ends on refresh. This is not real authentication; API mode, production builds, and non-local hosts do not enable the demo form. Staff sign-in is separate and is not affected.

In sample-data mode, the auction page links to an illustrative registration flow and My auctions status. A submitted demo registration is approved immediately. Registered demo bidders can enter a maximum on a lot and simulate competing bids to explore proxy bidding. These examples are simplified and do not model the real bid engine. Registration and bids exist only in memory and are cleared on sign-out or refresh; no terms, deposits, proof, registration, or bids are submitted.

The registration page and registered My auctions view link to a sample readiness preview for awaiting approval, deposit required, proof required, and ready to bid. Switching examples does not change registration or bidding access; no deposit or proof can be submitted.
