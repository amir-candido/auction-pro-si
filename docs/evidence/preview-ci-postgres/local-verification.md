# Preview CI PostgreSQL prerequisite

The 2026-12-28 GitHub Actions [run 52324044988](https://github.com/amir-candido/auction-pro-si/actions/runs/52324044988)
failed its staff suite: 24 tests passed and the connected staff lot test failed with
`ECONNREFUSED 127.0.0.1:55432`. The preview job did not start PostgreSQL.

The working-tree workflow starts the existing synthetic Compose service before the staff suite
and runs container cleanup even if the suite fails. The separate schema-reference job retains its
own service and cleanup.

On Windows, the existing synthetic PostgreSQL service was healthy. `npm.cmd run test:staff-web`
passed all 25 tests, including the connected staff lot test. `git diff --check` passed.
The GitHub Actions job has not yet run with this workflow change; local results do not verify
the hosted runner or satisfy the protected branch check.
