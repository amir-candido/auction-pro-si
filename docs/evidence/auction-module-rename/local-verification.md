# Auction module rename - local verification

The owner approved renaming the auction-facing modules from publication to auctions. Staff screen,
API routes and shared wire types use auction names; publication validation retains its specific
name. The change preserves HTTP routes and response codes, environment variables, database objects,
privileges, migrations and transaction behavior. Existing uncommitted work was retained.

On the working tree:

- `npm.cmd run typecheck:api` and `npm.cmd run typecheck:staff-web`: passed.
- `npm.cmd run build:staff-web` and `npm.cmd run build:bidder-web`: passed; staff build reported its existing large-chunk advisory.
- Targeted ESLint for the renamed modules and affected source files: passed.
- `npm.cmd run test:staff-web`: 21 of 22 passed outside the sandbox. The existing daylight-saving test failed with the previously recorded `2027-03-14T08:30:00.000Z` result.
- `node --test apps/api/tests/staff-access.test.ts`: could not exercise the tests because PostgreSQL on port 55432 refused connections. Compose startup also failed because Docker Desktop's Linux engine was unavailable. Once Docker Desktop is running, start the existing Compose services and rerun this command; preserve the synthetic volume.
- `git diff --check`: passed.

These checks establish local build and static consistency, not a successful API integration or browser verification. No deployed verification was performed.

Follow-up: the owner requested moving the staff auction screen and list into the auctions folder.
After moving them and updating imports and the walkthrough, `npm.cmd run typecheck:staff-web`,
`npm.cmd run build:staff-web`, targeted ESLint, and `node --experimental-strip-types --test
apps/staff-web/tests/auction-list.test.ts` passed. The list test ran outside the sandbox because
esbuild could not read the parent directory inside it. The build retained its large-chunk advisory.
