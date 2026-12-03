# Current handoff

## Current objective

Restart the API using Express and rebuild the database code from scratch. Retain the bidder and
staff web applications for later adaptation. Preserve accepted product and safety requirements,
and develop new tests alongside the new implementation.

## Status and next action

On `restart/express-api-database`, the old API, database, test suites, database scripts, obsolete
planning files and placeholder domain package have been removed. Backend-only shared code, an unreferenced staff integration module and
unused dependencies have been removed. The application READMEs describe the current disconnected previews.
Accepted product, session and audit decisions are retained in the product spec and decision record. No new backend or database exists.

Both web applications run disconnected sample-data previews. The bidder catalogue, auction and lot
detail use sample data directly. The staff application retains its Cloudscape prototype; inactive
staff integration modules and the now-unused shared package were removed. Review the retained
interfaces and accepted product requirements when planning future implementation. Do not build an
API or database yet. Frontend builds do not establish a usable or secure auction system.

## Architecture critique interview

The user ended the interview and asked to record accepted decisions. See the
[critique interview decisions](docs/architecture/decisions.md#architecture-critique-interview-decisions---2026-11-30),
the updated first-release spec and architecture contracts. Questions Q131 onward were not answered. The architecture overview and decision record were
reconciled for stale identity, replay, recovery and payment wording and broken references.
The critique is not fully resolved: transaction and SSE protocols, financial details, deployment,
security, operations, capacity and recovery implementation and evidence still require review. Do not
resume the interview automatically. No API or database implementation is authorized by this record.

## Cleanup review

The restart cleanup was reviewed against the accepted first-release spec and recorded decisions.
Both disconnected previews remain, including the Cloudscape staff prototype. Removed connected
staff and bidder integration code is available in Git history.
The architecture, live-update and readiness references were reconciled where
they still described removed backend components or the former migration. No API or database has been built or verified.

## Deployment direction

Initial deployments will use S3 and CloudFront for the bidder and staff frontends, and AWS EC2
for the API, PostgreSQL and required workers, through CI/CD. API requests will reach each public
EC2 instance directly without WAF; TLS termination, network controls and request limits require
design and review. The local PostgreSQL Compose scaffold and
local secret-resolver instructions were removed; no database volume was touched. The disconnected
web previews and their build tools remain. Issue #2 is complete: preview CI passed pull-request and
post-merge GitHub-hosted runs. Deployment, secret delivery and isolated synthetic
verification still need design and review; no AWS infrastructure was created. Deployed AWS
operations remain user-operated by default under AGENTS.md.

The owner confirmed that the first deployed preview tracer uses S3 and CloudFront from the outset;
see the [hosting decision](docs/architecture/decisions.md#frontend-tracer-hosting---2026-11-30)
and first-release spec version 0.4. The delivery design and dependency-aware issue breakdown still
require review before implementation or provisioning.

The owner selected AWS CDK for infrastructure as code; see the
[decision](docs/architecture/decisions.md#infrastructure-as-code---2026-11-30) and first-release
spec version 0.5. The detailed delivery design remains open for review.

Issue #3 delivery design is in progress. The owner agreed to TypeScript for CDK, confirmed a
separate non-production account, and selected the bidder preview for the tracer. On 2026-12-02,
the owner selected the CloudFront-provided hostname for that frontend and
`api.dreadlocksbycrochet.ca` for the future API server, superseding the earlier proposed frontend
hostname. Route 53 manages the existing domain; its hosted-zone account remains unknown. Evaluate
`ca-central-1` and minimize cost. The
[draft proposal](docs/architecture/frontend-delivery-proposal.md) described the remaining design
and review before implementation or provisioning.
The draft includes a candidate `ca-central-1` boundary, an incomplete cost model, browser-route and
permission concerns, and a dependency-aware breakdown. The frontend tracer no longer depends on
the existing DNS zone; verify its ownership and review API DNS, HTTPS and cross-origin access
before connecting an API. The delivery contract was later reviewed. GitHub issue #3 could not be retrieved because GitHub API access failed;
reconcile its body once accessible. No resources were provisioned.

On 2026-12-02 the owner accepted `ca-central-1`, stated a $50 monthly budget (currency and scope
not specified), and did not know expected usage. The proposal now records a planning scenario and
budget alert considerations. Current regional unit prices, other charges, account usage and the
budget currency still need verification before a reliable estimate or deployment review. GitHub
issue #3 remained inaccessible when retried. Continue the delivery design; do not interpret the
budget as permission to provision.

The owner subsequently asked to skip cost estimation for now and proceed with the rest. A concrete
draft delivery contract now covers current bidder routes, artifact publication and recovery,
permissions and testing seams. The owner accepted the delivery contract and issue breakdown and
authorized proceeding. The later version 0.6 decision removes the cost-review gate.

The local CDK frontend foundation adds a private retained S3 origin, distribution-scoped CloudFront
access, HTTPS redirect and navigation routing, with local synthesis and tests. It is not deployed.
The next slice is artifact delivery, including preview labeling, caching, version identity, scoped
publisher permissions and recovery. Bootstrap/execution permissions remain unreviewed; do not deploy
this foundation independently or treat local assertions as deployed verification. GitHub issue #3
remains unreconciled while access is unavailable.

Local verification on 2026-12-02: `npm run test:frontend-infra`,
`npm run typecheck:frontend-infra` and `npm run synth:frontend-infra` passed; bidder build and
sample tests, and staff typecheck and build also passed. The staff build reported its existing
large-chunk warning. Routing and stack tests initially failed before implementation; the stack
test also exposed an assertion expecting a literal account rather than the synthesized account
pseudo-parameter, which was corrected. CI has been updated locally but has not run remotely.

Artifact delivery is in progress. Local work adds a build archive with commit and SHA-256 identity,
a synthetic-preview notice, separate asset caching, CI artifact retention, and a draft operator
publisher with local ordering and failure tests. The synthesized GitHub OIDC role scopes access
to the preview and trusts the repository's `integration` environment; provider existence and GitHub
environment protections are unverified. The publisher is not approved or verified against
AWS. Next review GitHub OIDC publisher permissions and add deployment serialization,
extend the actual adapter and rollback failure tests, then reconcile the
operator-led deployment gate. Do not present this slice as complete or deploy the draft.
Bidder infrastructure now lives in `infrastructure/frontend/bidder-web`; add a separate staff
folder when its hosting work begins.

Local artifact-delivery checks on 2026-12-02: the infrastructure tests cover archive/entry identity,
tampering, publication ordering, a failed upload and retry, stale entry, asset verification, policy
scope and caching. A fake-AWS test exercises target checks, a full publish, retry and an immutable
asset conflict; it is not deployed evidence. The actual bidder build and sample catalogue test pass.

The draft publisher now serializes cooperating publishers and rollback with a conditional S3 lock,
held through viewer checks, and grants the synthesized publisher role access to that lock only.
A local fake-AWS scenario covers a held lock and recovery of the previous artifact after a marker
upload failure. A crash or uncertain AWS response can leave the lock; operator recovery must first
confirm no publisher is running. Direct writers can bypass the lock. OIDC environment protections,
the operator credential path and actual bootstrap/execution policies remain unverified; the default
CDK administrator execution policy needs a scoped alternative. Next review those permissions and
the deployment gate before operator-led AWS verification. No AWS
resources were created or verified; the publisher remains a draft.

The 2026-12-02 local permission review inventories the synthesized stack and bootstrap roles and
proposes separate bootstrap, infrastructure, CloudFormation, GitHub publisher and human publisher
responsibilities in the [delivery proposal](docs/architecture/frontend-delivery-proposal.md#local-permission-and-bootstrap-review---2026-12-02).
It identifies wildcard-only CloudFront creation actions, role-creation escalation risks and the
operator/OIDC trust mismatch. The concrete execution policy and boundary, existing bootstrap and
environment protections remain unverified. Next resolve those findings and review the required
resource cleanup before preparing an operator-led deployment. GitHub issue #3 was retried but remained
unavailable. No AWS calls or infrastructure changes were made.

The delivery proposal now includes a concrete candidate publisher-boundary policy, a guarded IAM
role-creation statement and action-by-action execution-policy review targets. These are unverified
drafts, not attachable deployment instructions. At that review the CDK publisher role had no
boundary and the guarded creation statement would reject it; the subsequent local change below
adds boundary attachment. CloudFront creation and replacement scope, existing
bootstrap state and GitHub protections remain open. No AWS calls made.

The local stack now requires a separately administered publisher boundary ARN and attaches it to
the publisher role. A synthesized-template test initially failed for the missing parameter, then
passed after implementation. The proposal starts with a dedicated explicit-deny-all boundary and
updates it only after an independent administrator reviews the actual bucket and distribution IDs.
This is a candidate operator sequence: policy ownership, exact execution policy, boundary version
control, identity, effective permissions and replacement behavior remain to be reviewed and
verified in AWS. No AWS commands or resources were used. Do not describe the artifact-delivery
slice as deployed or complete.

The delivery proposal now prepares the first operator-run, read-only caller identity check. Next
obtain the non-production account ID and named non-root profile approval, have the user run that
check, and tailor bootstrap/OIDC inspection to the verified result. Do not run deployed AWS commands
as an agent. Resource creation remains gated by permission and deployment review.

The owner approved account `373130539423`, region `ca-central-1` and profile `devAdmin` for
user-operated read-only review. STS confirmed that account and a non-root IAM user. Owner-run
reads found no `CDKToolkit` stack in the region and no GitHub OIDC provider in the account.
This does not rule out a differently named bootstrap or unrelated resources. Next have the owner
inspect the expected bootstrap qualifier's version parameter and execution role, then review the
result and the concrete scoped setup. No resources were created or changed.

The owner then checked the expected `/cdk-bootstrap/hnb659fds/version` parameter and
`cdk-hnb659fds-cfn-exec-role-373130539423-ca-central-1` role; both were absent. Review a new
bootstrap and GitHub provider setup with scoped execution policy, while accounting for any other
resources or bootstrap configurations. No AWS resources were created or changed.

The delivery proposal now identifies the missing GitHub provider's intended issuer and audience,
its shared-resource ownership and environment-protection checks. The owner was asked whether
to resume cost estimation and whether the `integration` GitHub environment already had
branch restrictions. The owner then removed the cost-review gate and reported that the GitHub
environment did not exist; its subsequent creation and verification are recorded below. Do not
provision based on the read-only review.

The owner approved spec version 0.6 removing the cost-review requirement; resource cleanup,
permission review and deployment approval remain. The owner reports creating the `integration`
environment with the requested `main` branch rule. Independently verify its effective settings and
review branch/workflow protection before enabling OIDC trust. GitHub API access still fails from
this workspace. The publisher role and bootstrap policies remain unverified.

The local publisher role now uses the `/auctionpro/bidder-preview/` IAM path, allowing future
infrastructure policy to limit its role namespace. The synthesized-template test failed for the
missing path before the change and passes afterward. The path alone grants or denies nothing; the
exact creation and lifecycle policy, generated role name and boundary enforcement remain open.
Review any role replacement before changing a deployed path. No AWS resources were changed.

The owner-run GitHub API checks confirmed selected deployment branch policies and exactly one
branch rule, `main`, for `integration`. Review branch and workflow protection separately before
enabling the OIDC publisher. The local S3 origin now has an account- and region-derived fixed name
for scoped permissions. A synthetic-account test failed before the name was added and passes now;
the full infrastructure test suite, type-check and synthesis pass. For the approved account the
expected bucket is `auctionpro-bidder-preview-373130539423-ca-central-1`; name availability and
ownership are not verified. A fixed name requires a deliberate retained-bucket replacement plan.
No AWS resources were created or modified.

The current local CDK bootstrap template also gives its deployment role broad CloudFormation
permissions, independent of the execution policy. The delivery proposal records the need to
contain that role and control its assumption and access to existing stack service roles before
bootstrap. A scoped execution policy alone does not resolve this. The pending owner-run checks
are main-branch protection and the proposed origin bucket; an S3 error does not establish global
name availability. Continue from their results and the permission review; no deployment or
deployed verification is authorized by the read-only account approval.

The owner-run GitHub branch endpoint subsequently reported `main` as unprotected, with required
status-check enforcement off. Review rulesets, repository access and workflow safeguards before
enabling publisher trust. The attempted S3 check failed local argument validation because the
options were separate shell commands. The corrected owner-run check returned 404, which does not
prove bucket-name availability or ownership. Next review the active rules applying to `main`,
workflow access and scoped bootstrap permissions. No AWS resource was created or changed.

With owner authorization, direct GitHub reads confirmed this repository is private and the caller
has admin access. Active branch rules and branch protection endpoints returned 403 with an
upgrade-or-public-repository message. The environment API reports the configured branch policy,
but GitHub documents private-repository deployment branches as requiring Pro, Team or Enterprise;
effective enforcement remains unverified. Resolve the plan and protection path before OIDC trust.
Issue #3 was retrieved: its cost-estimate acceptance criterion conflicts with the owner's later
spec 0.6 decision. Propose correcting that criterion; the issue remains open and unchanged.

The owner made the repository public. GitHub reads confirmed public visibility, the integration
environment's sole `main` branch rule, and initially no active rules or branch protection. With
owner authorization to proceed, `main` branch protection was configured and read back: pull
requests and the `Build and check previews` GitHub Actions check are required for everyone,
including administrators; force pushes and deletion are disabled. Zero approving reviews are
required, so this does not enforce independent review. The GitHub read confirms configuration,
not an exercised denial or environment-rule enforcement. GitHub OIDC trust and deployed AWS
resources remain uncreated; continue the scoped bootstrap and execution review.

Agent-run read-only AWS checks, explicitly authorized by the owner, verified the approved STS
identity and found the four expected `hnb659fds` deploy, file-publishing, image-publishing and
lookup role names absent. The account already has a deployed CloudFront distribution and an OAC;
no CloudFront functions were listed. Preserve those existing resources. AWS documents no OAC
resource-tag condition, and its ID is assigned on creation, so a wildcard lifecycle grant could
affect an existing site. Resolve and verify a bounded creation, rollback and replacement protocol
before deploying; the candidate staged exact-ID policy is not yet a verified solution. No AWS
resources were modified.

The delivery proposal now describes a staged OAC import candidate: independently create a preview
OAC, capture its ID, grant exact-ID lifecycle access, then import it into a separately managed
CloudFormation stack and pass its ID to the preview. AWS documents OAC import support and prohibits
creation or property changes in an import change set. This is a design candidate, not a tested
procedure or authorization to create resources. Confirm the import identifier, execution and
bootstrap policies, failure recovery, ownership and lifecycle; then implement and test the local
CDK seam if the direction is suitable. A read-only regional CloudFormation schema check identifies
the OAC primary identifier as `Id` and declares exact-resource get/update/delete handler actions;
it does not validate import or effective permissions. Other handler schemas include optional
actions and boundary removal, not a ready-to-grant policy. Existing CloudFront resources must
remain untouched.

A [candidate transaction map](docs/architecture/bid-transaction.md#proposed-transaction-map-for-review)
has been reviewed against the current contracts. The [review findings](docs/architecture/bid-transaction.md#review-findings---2026-11-30)
identify unresolved writer coverage, concrete lock-graph proof, replay authorization and worker
progress. Next, develop and review the replay authorization and worker selection contracts, then
review the concrete schema and lock graph before prototyping. Operator workload targets and
concurrent test evidence remain open. The owner reaffirmed the [auction-row locking direction](docs/architecture/decisions.md#auction-row-locking-direction---2026-11-30);
the detailed candidate protocol is not yet approved for implementation.
