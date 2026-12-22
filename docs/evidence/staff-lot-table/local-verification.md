# Staff lot table verification

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

The owner approved a searchable table with 25 lots per page. The existing staff-screen
boundary uses synthetic lot responses to check the table, page navigation, searching from
another page, currency display and opening a selected lot's editor. The API continues to
return the complete list; pagination and search operate in the browser.

The focused test first failed on 2026-12-19 with `lots appear in a table`, before the
table was implemented. After implementation, `node --experimental-strip-types --test
apps/staff-web/tests/lot-list.test.ts` passed. Staff type checking, targeted ESLint and
the staff production build also passed. `npm.cmd run test:staff-web` passed all 25 tests,
including the existing connected draft-lot workflow. The build reported its existing large-chunk
warning. Real-browser verification remains to be done.
