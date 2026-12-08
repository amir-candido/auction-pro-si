# Staff web

The Cloudscape staff application includes a locally connected auction publication screen at
`/publication`. Other paths show the retained sample-data prototype. Use synthetic data only.
Set `VITE_STAFF_AUTH_DOMAIN` and `VITE_STAFF_CLIENT_ID` for the staff identity provider;
the registered callback and logout URL must be the application origin plus `/publication`.
The Vite development server proxies `/api` to the local API on port 3000. Set
`VITE_STAFF_PUBLICATION_LIVE=true` to select publication at the root path as well.
Access tokens are held in memory, with no refresh implementation. PostgreSQL checks current staff
access on protected operations. A deployed Cognito logout and revocation timing check remains open.

From the repository root run `npm run dev --prefix apps/staff-web`. Verify with
`npm run test:staff-web`, `npm run typecheck:staff-web` and `npm run build:staff-web`.
Synthetic browser and deployed verification are separate from these checks.
