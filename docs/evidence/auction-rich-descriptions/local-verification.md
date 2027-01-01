# Rich auction descriptions - local verification

Working-tree verification; no commit, deployment or release acceptance is implied. Synthetic data only.

- Bidder rendering test initially failed because the marked description appeared as plain text;
  it passed after rendering was implemented.
- The authenticated HTTP test initially returned 201 for an unsafe JavaScript link; it returned
  400 after server validation was added. Valid formatted content was saved and read back.
- Staff editor test initially failed because the editor did not exist; it then passed with a
  formatted description reopened and edited. The existing staff workflow test checks the saved
  request carries the edited description.
- `npm.cmd run test:staff-web`: 26 passed, including the editor and save workflow.
- `node --test apps/api/tests/draft-lots-http.test.ts`: passed with local PostgreSQL.
- `npm.cmd run test:bidder-web`: 4 passed, including headings, lists, links and plain text.
- `npm.cmd run typecheck:api`, `npm.cmd run typecheck:staff-web`,
  `npm.cmd run build:staff-web` and `npm.cmd run build:bidder-web`: passed. Vite reported a
  large-chunk warning in the staff build. `git diff --check` passed.
- A real browser visual and keyboard-accessibility check, deployed verification, and release
  acceptance have not been performed. The bidder sample catalogue is not connected to staff
  auction data; the connected `/auctions` view is covered by the bidder rendering test.

Quill 2.0.3 has [GHSA-v3m3-f69x-jf25](https://github.com/advisories/GHSA-v3m3-f69x-jf25)
concerning HTML export of formula and video embeds. This slice excludes embeds in the editor
and API, persists text operations and renders React elements instead of exporting Quill HTML.
The advisory remains a dependency finding and should be reassessed on upgrades.
