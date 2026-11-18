# AuctionPro learning site

This is a local Docusaurus site. It is an early foundation; see [WORK_PLAN.md](WORK_PLAN.md) and [LEARNING_MAP.md](LEARNING_MAP.md) for planned lessons and progress.

Use Node.js 20 or newer and npm. From this directory:

```sh
npm ci
npm start
```

Open the local address printed by Docusaurus. The development server binds to loopback. To produce a static build, run `npm run build`; `npm run serve` serves that build locally. The build is not a deployment and no hosting destination is configured.

The site uses a grouped learning-path sidebar, Docusaurus documentation navigation and browser find. A dedicated full-text search implementation is not configured yet and should be chosen when the volume of lessons warrants it.

## Maintaining lessons

A lesson's author or assigned reviewer should recheck its sources when the linked code, specification or roadmap status changes, and periodically review the path as a whole. Ownership and review cadence have not yet been assigned. For each substantive update, inspect later migrations as well as the original, distinguish a test's assertions from recorded execution evidence, update the checked date and open questions, and run the site build and root `npm run docs:status-check`. Docusaurus checks site links; repository paths written as code still require manual verification. Subject reviewers should review correctness, security and operations lessons; a newcomer should try the labs. Record results and skipped checks in `WORK_PLAN.md`. Site completion does not accept the product or authorize hosting.
