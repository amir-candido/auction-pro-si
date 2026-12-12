# Staff web

The connected staff application uses `/staff/auctions` and `/staff/settings`. The existing
`/publication` entry redirects to Auctions after sign-in. Other paths show the retained
sample-data prototype. Use synthetic data only.
Set `VITE_STAFF_AUTH_DOMAIN` and `VITE_STAFF_CLIENT_ID` for the staff identity provider;
the registered callback and logout URL must be the application origin plus `/publication`.
The Vite development server proxies `/api` to the local API on port 3000. Set
`VITE_STAFF_PUBLICATION_LIVE=true` to select publication at the root path as well.
Use the left-hand **Staff workspace** menu to switch between
**Auctions** and **Settings**. The settings screen reads and saves through the local API; the
sample-data prototype shown at the default root does not persist its settings. Apply the API
migrations to the intended synthetic database and configure the staff API and identity provider
before using the connected application.
The auction editor offers a searchable time zone drop-down. Its bidding start and close pickers use
the auction's named time zone. Staff
choose an occurrence when a clock change repeats a time; nonexistent local times cannot be saved.
Access tokens are held in memory, with no refresh implementation. PostgreSQL checks current staff
access on protected operations. A deployed Cognito logout and revocation timing check remains open.
After a fresh sign-in the app returns to the requested staff route. A staff deployment must serve
the app's `index.html` for `/publication`, `/staff/auctions` and `/staff/settings`, including
direct requests and refreshes; no staff deployment configuration is implemented here.

From the repository root run `npm run dev --prefix apps/staff-web`. Verify with
`npm run test:staff-web`, `npm run typecheck:staff-web` and `npm run build:staff-web`.
Synthetic browser and deployed verification are separate from these checks.
