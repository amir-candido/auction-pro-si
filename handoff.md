# Current handoff

## Current objective

Restart the API using Express and rebuild the database code from scratch. Retain the bidder and
staff web applications for later adaptation. Preserve accepted product and safety requirements,
and develop new tests alongside the new implementation.

## Status and next action

On `restart/express-api-database`, the old API, database, test suites, database scripts, obsolete
planning files and placeholder domain package have been removed. Backend-only shared code, an unreferenced staff integration module and
unused dependencies have been removed. The application READMEs describe the current disconnected previews.
Open requirements and historical defect observations are recorded in
[restart open work](roadmap/restart-open-work.md); accepted product, session and audit decisions
are retained in the product spec and decision record. No new backend or database exists.

Both web applications run disconnected sample-data previews. The bidder catalogue, auction and lot
detail use sample data directly. The staff application retains its Cloudscape prototype; inactive
staff integration modules and the now-unused shared package were removed. Review the retained
interfaces and accepted product requirements when planning future implementation. Do not build an
API or database yet. Frontend builds do not establish a usable or secure auction system.

## Cleanup review

The restart cleanup was reviewed against the accepted first-release spec and recorded decisions.
Both disconnected previews remain, including the Cloudscape staff prototype. Removed connected
staff and bidder integration code is available in Git history; the material interface gaps and
review work are recorded in [restart open work](roadmap/restart-open-work.md#restart-interface-review).
The architecture, live-update and readiness references were reconciled where
they still described removed backend components or the former migration. Next, review the recorded
interface gaps and remaining design contracts against the accepted spec before planning any new
implementation. No API or database has been built or verified.

## Deployment direction

Initial deployments will use AWS EC2 through CI/CD. The local PostgreSQL Compose scaffold and
local secret-resolver instructions were removed; no database volume was touched. The disconnected
web previews and their build tools remain. CI/CD, deployment, secret delivery and isolated synthetic
verification still need design and review; no pipeline or infrastructure was created. Deployed AWS
operations remain user-operated by default under AGENTS.md.
