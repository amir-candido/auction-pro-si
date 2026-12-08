# Historical handoff snapshot - 2026-12-03

This is a preserved historical record, not the current handoff. Its chronological entries include
superseded status, instructions, authorizations and next actions. Use current project instructions,
the live handoff, canonical documents and tracker for present direction.
Links in the preserved text below were written relative to the repository root and may not resolve
from this archived location; use their paths relative to the repository root when needed.

The ordered plan to improve workflow and context management is in
[docs/dev-workflow.md](../../../docs/dev-workflow.md#workflow-improvement-plan); its steps are not yet complete.
The draft issue #4 task folder provided focused review tasks; creating it did not select or authorize
them. Its architectural findings are now summarized in [Architecture.md](../../architecture/Architecture.md#bid-decision-replay).

## Preview tracer decision - 2026-12-03

The owner chose to move on from the synthetic preview and defer durable known-good artifact
preservation, a recovery or forward-fix rehearsal, scoped-permission verification and teardown
verification. GitHub OIDC automation remains deferred. The deployed and repeat-publication evidence
and limitations are in the [delivery proposal](../../../docs/architecture/frontend-delivery-proposal.md).
Issue #5 is closed as not planned at the owner's request; its deferred criteria are not claimed complete. This decision does not
authorize release, teardown, broader permissions or a change to the CI/CD direction for client
deployments. The browser visual check remains unverified.

The owner will decide when to revisit artifact preservation, the recovery or forward-fix rehearsal,
scoped-permission and teardown verification, and the browser visual check. Do not raise these items
in future project discussions unless the owner brings them up.

The next independent open issue is #4, a bounded design review of bid replay authorization and
closing-worker selection. It does not authorize implementation of the bid engine. Await the owner's
choice of next work; the earlier instruction not to build the API or database remains in force.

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
[critique interview decisions](../../../docs/architecture/decisions.md#architecture-critique-interview-decisions---2026-11-30),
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
see the [hosting decision](../../../docs/architecture/decisions.md#frontend-tracer-hosting---2026-11-30)
and first-release spec version 0.4. The delivery design and dependency-aware issue breakdown still
require review before implementation or provisioning.

The owner selected AWS CDK for infrastructure as code; see the
[decision](../../../docs/architecture/decisions.md#infrastructure-as-code---2026-11-30) and first-release
spec version 0.5. The detailed delivery design remains open for review.

Issue #3 delivery design is in progress. The owner agreed to TypeScript for CDK, confirmed a
separate non-production account, and selected the bidder preview for the tracer. On 2026-12-02,
the owner selected the CloudFront-provided hostname for that frontend and
`api.dreadlocksbycrochet.ca` for the future API server, superseding the earlier proposed frontend
hostname. Route 53 manages the existing domain; its hosted-zone account remains unknown. Evaluate
`ca-central-1` and minimize cost. The
[draft proposal](../../../docs/architecture/frontend-delivery-proposal.md) described the remaining design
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
responsibilities in the [delivery proposal](../../../docs/architecture/frontend-delivery-proposal.md#local-permission-and-bootstrap-review---2026-12-02).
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

The local preview stack now requires `OriginAccessControlId` and uses it for its distribution,
without creating an OAC. A synthesis test first failed because the parameter was absent, then
passed after the change; the existing bucket-policy and private-origin assertions still pass.
The ID format check does not verify the actual OAC. A separate OAC stack, import, effective
permissions and deployed verification remain outstanding; the stack is not ready to deploy.
Local verification: `npm run test:frontend-infra` passed 14 tests, and
`npm run typecheck:frontend-infra`, `npm run synth:frontend-infra` and `git diff --check` passed.

The separate OAC CDK app now synthesizes a single retained S3 OAC using SigV4 and always signing;
it exports the OAC ID and has no CDK metadata resource. Its import-oriented synthesis test failed
before the stack existed, then passed. The 15 infrastructure tests, type-check, both synthesis
commands and diff check passed locally. The synthesis commands share `cdk.out` and must run
sequentially; an initial concurrent run produced the wrong displayed template and was repeated
sequentially. CI now includes both commands locally; remote CI has not run this change. The OAC
creation and import procedure, scoped IAM policies and deployed verification remain outstanding.

The delivery proposal now records the OAC import mapping (`OriginAccessControl` logical ID and
`Id` identifier), an initial exact-ID read-only policy statement, and change-set and recovery
checks. A synthetic version passed Access Analyzer policy validation with no findings. IAM custom
policy simulation initially appeared inconclusive because the query omitted nested per-resource
results. The corrected results allowed a read of the synthetic preview ID, denied a read of the
existing OAC, and denied update and delete on both. This is a synthetic policy test, not an actual
role or deployed verification. An import change set for a new stack itself
creates an empty stack; no change set or resource was created. Complete scoped roles and resolve
effective permission verification before an operator-approved resource change.

The synthetic OAC read-only policy simulation was rechecked using nested per-resource results: it
allowed the fake preview OAC read, denied the existing OAC read and denied update/delete on both.
A separate candidate import-deployer fragment scoped to the OAC stack and service role passed IAM
Access Analyzer and synthetic tests for intended stack, unrelated stack and wrong role; PassRole,
recovery and effective role behavior remain unverified. The OAC stack now uses CDK's bootstrapless
synthesizer: its test first failed on the bootstrap-version parameter, then passed when removed.
This does not authorize a deploy or configure a service role; the main preview still uses bootstrap.
After this change, `npm run test:frontend-infra` passed all 15 tests,
`npm run typecheck:frontend-infra` and `npm run synth:frontend-oac` passed, and `git diff --check`
passed. AWS policy simulations and validation made no resource changes.

The candidate OAC import-deployer policy now requires a nonempty OAC-only import-type context.
Synthetic IAM simulations allowed that case and denied another type, mixed types and missing
context. PassRole simulation allowed only the candidate role for CloudFormation, denying another
role, EC2 and missing service context. Access Analyzer returned no findings. These tests use
supplied contexts and do not prove CloudFormation supplies them as expected, establish actual
effective permissions or constrain which OAC is imported; exact-ID and change-set review remain
necessary. No AWS resources were changed.

The proposal now includes a synthetic, account-wide create-only OAC grant and a candidate
CloudFormation service-role trust policy. IAM simulation allowed creation while denying get,
update and delete for both the existing and synthetic OACs; Access Analyzer found no issues in
either policy. Other attached grants and actual roles remain unverified. Because creation cannot
be scoped to a particular OAC name, a separately administered short-lived grant and uncertain
response reconciliation are still required. Stack access must be constrained separately from
service-role trust. No AWS resources were changed.

Issue #3's outdated cost-estimate criterion was corrected to match the owner's accepted version
0.6 decision. A GitHub readback confirmed the other criteria and that the issue remains open.

Read-only AWS checks found the proposed preview and OAC stack names absent, no OAC with the
proposed preview name and no IAM role named `oac-execution`. These checks are point-in-time, do
not reserve names and do not authorize creation. The candidate creator policy now shows an expiry
condition: synthetic IAM tests allowed before expiry and denied at expiry, afterward and without
time context; Access Analyzer found no issues. Its example timestamp is not an operational grant,
and other policies can still permit creation. No AWS resources were changed.

The CloudFront distribution permission review identified a concrete tag-boundary escalation:
synthetic IAM simulations allowed adding the identifying tag to the existing distribution and
then updating it when the corresponding hypothetical resource-tag context was supplied. No tags
or distribution were changed. Creation-time tagging and protection of the ownership tag must be
resolved before relying on tag-based lifecycle permissions.

The OAC import proposal now records failure and teardown decision points, including AWS's warning
that import does not compare template properties with the actual OAC. Independently compare before
import and detect drift after success; retain the OAC on removal and review all distribution
associations before any separate deletion. These are untested recovery decisions, not permission to
act on AWS resources.

Read-only CloudFormation template summary confirmed the actual local OAC template has the single
OAC logical resource, import identifier `Id` and no parameters. `validate-template` also succeeded
without reporting IAM capabilities. Neither check created a stack or proves import or deployed
permissions.

Read-only IAM inspection found that `devAdmin` belongs to an `Administrators` group with the
AWS-managed `AdministratorAccess` policy attached. Additional organizational or other controls
were not inspected. Adding a narrow allow directly to this user would not restrict the existing
group grant. Prepare a separately scoped creator role and safe session mechanism before testing
the candidate least-privilege creation path; the role and its policies do not yet exist.

The installed AWS CLI is `2.35.8`; AWS's `2.42.0` changelog introduces the documented
`credential_cache = memory` setting. Default role profiles cache temporary credentials on disk,
and CLI history or debug output can also expose them. Verify a supported memory-only path before
assuming a creator role; do not delete existing caches or change the user's AWS configuration.
For a possible isolated review, AWS CLI `2.42.0` was downloaded to `/tmp`, its signature was
verified against AWS's published signing-key fingerprint, and its version was confirmed. The
system CLI and AWS configuration were not changed. A local synthetic STS test first opened the
user's existing CLI session telemetry database for writing; its contents were not inspected or
deleted. A repeat with session-ID telemetry disabled succeeded without traced CLI cache-path writes.
A separate synthetic static-credential source-profile test also succeeded without traced cache-path
writes. No real role credentials were used. Actual `devAdmin` source and history behavior remain
unverified.

The proposal now names a candidate `oac-creator` role under the preview IAM path with a sole
time-limited create grant and trust limited to the approved `devAdmin` IAM user. Access Analyzer
found no trust-policy issues. This is not an existing role or approval to create it, and trusting
the user does not restrict that user's separate administrator access. Verify the role name,
effective permissions and safe session path before any explicitly approved resource change.
The candidate `oac-creator` IAM role name subsequently returned `NoSuchEntity` in a read-only check;
this does not reserve it. The initial staged change, if separately approved, would create this
time-limited role and one OAC only; the distribution, bootstrap and publisher remain separate work.

The owner explicitly authorized the staged creation. On 2026-12-03 UTC, the agent verified
`devAdmin` in account `373130539423`, created role `/auctionpro/bidder-preview/oac-creator`
and confirmed its sole inline create-only grant expires at `2026-12-03T05:17:35Z`; it has no
attached managed policies. The approved assumed role created preview OAC `EW61BKQ768Z18`.
An independent read confirmed its reviewed name, S3 origin, always signing and SigV4; inventory
also still listed the pre-existing OAC. The isolated CLI assumed-role identity was verified and
its traced identity request showed no AWS-directory write attempts. This does not prove every
possible credential persistence path. Both new resources remain for review; no import, distribution
or deployment was authorized. Next review exact-ID import permissions and the import procedure;
cleanup or extending the expired grant requires a separate decision.

The exact-ID import review now uses preview OAC `EW61BKQ768Z18`. The local OAC synthesis retains
the single resource and matches the independently read configuration when the account ID resolves.
IAM Access Analyzer returned no findings for the exact-ID read candidate; custom-policy simulation
allowed the preview read and denied the existing OAC read and update/delete on both. This is not
an effective service-role or import test. AWS lists OAC import and drift detection support; drift
permissions require separate review. Next complete the service-role and operator permissions and
prepare a reviewed change-set sequence before seeking authorization for another deployed change.

The import operator fragment now limits create and execute to change set
`preview-oac-import-20261203`. Access Analyzer returned no findings; supplied-context simulations
allowed the intended create and execute and denied wrong names, a missing execute name and another
stack. The proposal inventories candidate service, operator, inspection and drift permissions and
records separate role, change-set creation, execution and drift review stages. It remains incomplete:
actual effective permissions, service-call contexts, cross-Region OAC ownership and recovery need
review before a deployed change; no roles or change sets were created in this review.

An inspection and drift policy candidate now scopes stack actions to the proposed OAC stack and
OAC read to `EW61BKQ768Z18`; two CloudFormation read actions require `*` and their account-wide
information exposure is documented. Access Analyzer returned no findings, and custom-policy
simulations checked intended and other stacks, both OACs and denied update/execute. A read-only
`describe-stack-resources` physical-ID lookup in approved `ca-central-1` reported no stack; direct
creation and independent readback also establish provenance. Other Regions were not checked and
require target-region approval before deployed commands; cross-Region ownership is not verified.
Next review the wildcard information exposure and prepare concrete role and change-set commands,
including a bounded cross-Region verification plan and effective-permission limitations.

Read-only enumeration through `ca-central-1` returned 19 enabled Regions. The proposal now records
a bounded physical-ID lookup plan, exact service-role creation candidate and import change-set
request; it also records that `oac-execution` and `oac-import-operator` were absent in point-in-time
name checks. The operator policy/session and effective permissions are still incomplete; these are
unexecuted candidates, not a deployment runbook. Other Regions need explicit target approval before
agent-run lookups; no role or change set was created by this review.

The owner authorized the cross-Region lookup. The agent reverified `devAdmin` and the enabled
Region list, then queried the preview OAC physical ID in all 18 other enabled Regions; each returned
the specific no-stack response. Together with the earlier `ca-central-1` result, no stack
association was found at the time of these checks. The results do not prevent a later association.
No AWS resources changed. Next complete the proposed operator policy and safe session review, then
prepare the next deployed step for the user's decision.

A [candidate transaction map](../../../docs/architecture/bid-transaction.md#proposed-transaction-map-for-review)
has been reviewed against the current contracts. The [review findings](../../../docs/architecture/bid-transaction.md#review-findings---2026-11-30)
identify unresolved writer coverage, concrete lock-graph proof, replay authorization and worker
progress. Next, develop and review the replay authorization and worker selection contracts, then
review the concrete schema and lock graph before prototyping. Operator workload targets and
concurrent test evidence remain open. The owner reaffirmed the [auction-row locking direction](../../../docs/architecture/decisions.md#auction-row-locking-direction---2026-11-30);
the detailed candidate protocol is not yet approved for implementation.

The import operator candidate now combines inspection and exact named-change-set permissions,
with a synthetic expiry on create, execute and PassRole. Access Analyzer found no issues;
custom-policy simulations covered intended actions before expiry, denial at expiry, another stack
and change-set name, the existing OAC and OAC update. The proposed isolated memory-cache session
is based on the previously verified creator path, not an actual operator session. No role was
created. Next review an actual short expiry and concrete issuance/session steps, then seek explicit
authorization for any deployed role changes.

The reviewed operator policy is now a local JSON template with invalid expiry placeholders;
synthetic substitution matched the previously simulated policy. The delivery proposal contains
candidate 30-minute materialization, operator-role issuance, readback and isolated-session steps.
These commands have not been run against AWS. The proposed first deployed slice would create two
IAM roles, with the operator's changing grants expiring after 30 minutes; it would create no stack,
change set or site. Review the materialized policies and obtain explicit execution authorization
before any role creation. No AWS resources changed in this preparation.

The owner explicitly approved creation and verification of the two OAC import roles. On
2026-12-03 UTC the agent verified `devAdmin`, created `oac-execution` and `oac-import-operator`,
and read back each role's exact trust and sole inline policy, no managed policies and no boundary.
Access Analyzer returned no findings on the materialized operator policy; its mutation grants
expire at `2026-12-03T05:44:44Z`. The isolated memory-cache CLI assumed the operator and returned
the expected identity with no traced AWS-directory write attempts in that request. Organization
controls, actual CloudFormation request context and import remain unverified. Both roles remain;
no stack or change set was created. Next review the import change-set request and obtain explicit
authorization for any deployed change; do not silently renew the expiring grant.

The import change-set preflight re-synthesized the retained single-OAC template, verified its
properties against the live preview OAC and confirmed the target stack was absent. CloudFormation
template summary and validation passed; the reviewed template SHA-256 was
`16b0a3b11443ae451a907800d08b29d5908d026f6aab9150b8047da0f99c5c75`. The candidate request now
uses the verified isolated CLI and memory-cache profile. No stack or change set was created.
Next obtain explicit authorization for the change-set/empty-stack creation; check that the
operator grant has not expired, and review the result before any import execution.

The owner authorized change-set creation and inspection. The first request was rejected because
CloudFormation does not allow adding `Outputs` during import; no stack or change set remained from
that request. On the existing template seam, a regression assertion first failed for the output;
removing it made all 15 infrastructure tests, type-check and OAC synthesis pass. CloudFormation
template validation and identifier summary also passed. A corrected request created stack
`AuctionProBidderPreviewOac` in `REVIEW_IN_PROGRESS` and change set `preview-oac-import-20261203`
in `CREATE_COMPLETE` / `AVAILABLE`. It proposes exactly one import, the preview OAC `EW61BKQ768Z18`,
uses the reviewed service role, and its stored template matches the corrected local template.
The stack contains no resources yet. The template correction is locally verified and change-set
creation succeeded, but the import is not executed or verified. Next recheck the change set and
role grant expiry and obtain explicit authorization before executing the import.

The owner explicitly authorized the import execution and inspection. On 2026-12-03 UTC, preflight
rechecked the exact change set, empty stack, roles and grant, stored template and preview OAC; the
verified scoped operator executed it. CloudFormation reported `IMPORT_COMPLETE` and lists the
intended OAC `EW61BKQ768Z18` as the stack's only resource. An independent read matched its reviewed
configuration; the existing account OAC remained in inventory. CloudFormation reported skipping
stack-level tags because applying them would cause a replacement. Drift is `NOT_CHECKED`; review
and authorize drift detection separately before treating configuration drift as verified. No
distribution or site was deployed.

The owner authorized drift detection. On 2026-12-03 UTC CloudFormation detection
`d084ab00-eedb-11f1-b334-06ffcf8d41fb` completed with stack `IN_SYNC`, zero drifted resources and
resource `OriginAccessControl` / `EW61BKQ768Z18` `IN_SYNC` with no property differences. The
imported OAC is verified at that point in time. The preview distribution, bootstrap, publisher
permissions and deployed site remain outstanding; continue their review before deployment.

The hosting permission review identifies a possible separately created and imported CloudFront
distribution, with exact-ID lifecycle permissions, as an alternative to the unresolved tag-based
containment. AWS documents import and drift support for distributions and functions; this does not
prove a workable procedure. The current stack's bucket, function, distribution, bucket policy and
publisher dependencies require a staged design and import/rollback review. Next map those stages
and the exact import requirements before choosing stack boundaries or preparing AWS changes.
Human publisher and GitHub OIDC effective permissions remain separate review gates. No AWS calls or
resources were changed during this review.

The proposal now maps a candidate single-stack sequence: establish the private bucket and LIVE
router, independently create the distribution, import it using an exact-ID service grant, then add
the distribution-scoped bucket policy and bounded publisher in a separate update. Local synthesis
identified the current dependencies and confirmed the distribution lacks the `DeletionPolicy`
required for import. This sequence is untested and requires reviewed permissions, staged templates,
failure recovery and bootstrap containment. Next examine handler permissions and a local staged
template seam before selecting an implementation. No AWS commands or resources were changed.

A local temporary template projection showed that the baseline's three resource definitions can
remain structurally unchanged while adding only a retained distribution with no outputs. This does
not establish CloudFormation acceptance, stable CDK stage generation or safe permissions; the
intermediate also introduces an unverified new parameter. The proposal now provides user-operated,
read-only identity and regional resource-schema commands to inventory distribution and function
handler permissions. Next review their output and design stable staged synthesis before any AWS
change. No deployed AWS commands were run during this experiment.

The owner ran the prepared identity and regional type-schema reads. The identity matched account
`373130539423` and `devAdmin`; the distribution primary identifier is `Id` and the function's is
`FunctionARN`. The proposal records the handler findings, candidate exact-resource read scopes and
the distinction between CloudFront API operation names and IAM actions. Handler declarations are
not a proven minimum or effective-permission test. Next design a stable local staged-synthesis seam
and review the complete creation, update and rollback policies before any deployment. No resources
or policies were changed by these reads.

The local `FrontendStack` now has test-only baseline and import synthesis modes. A regression test
first failed because the distribution was not retained; after implementation the complete staged
templates differ only by that retained distribution, and its properties match the normal full
template. The baseline's OAC parameter is intentionally unused and produces a CDK warning. The
17 infrastructure tests, infrastructure type-check and a structural comparison of the normal
full template against its pre-change synthesis passed. These modes use bootstrapless synthesis;
the later transition to the normal template, IAM policies, import acceptance and deployed behavior
remain unverified. Next review that transition and the scoped baseline and import policies. No AWS
operation was run.

The staging seam now includes a local `ready` mode for the subsequent bucket grant and bounded
publisher. A regression test initially failed because this stage dropped distribution retention;
it now confirms the distribution, bucket and function remain unchanged, the TLS deny and
distribution-scoped grant are present, and the publisher has its boundary. All 18 infrastructure
tests and the type-check passed. The local baseline still warns about an unused OAC parameter.
Next review the precise staged policy and actual change-set requirements; the GitHub provider,
publisher boundary, effective permissions and deployed behavior remain unverified. No AWS operation
was run.

The staged permission review now separates baseline, independent distribution creation, import,
ready update and later publishing. It records that exact bucket scoping does not constrain the
contents of a replacement bucket policy or prevent changing/removing the public-access block, and
that wildcard CloudFront function creation can create other functions. The proposal identifies
template and operator controls, rollback and effective-permission checks; it is not an attachable
policy. Next develop a concrete narrowly scoped baseline service-role candidate and review its
rollback and function-creation containment. No AWS operation was run.

The owner requested a practical path to deployment. A local operator-only template now creates the
private origin, router and new distribution using the imported OAC, without a bootstrap or GitHub
publisher role. It uses the operator's CloudFormation credentials, which may have broader access
than the proposed resources; inspect the new-stack change set and protect the existing distribution.
The bucket and distribution are retained, so failed deployment and later teardown require deliberate
cleanup and the distribution can incur charges. The 19 infrastructure tests, infrastructure
type-check, bidder build and sample test passed. The local synthesized template is
`/tmp/auctionpro-operator-preview/AuctionProBidderPreview.template.json` (SHA-256
`361faeb5bd1a863c79c553a28cc971a57994c9a347b2863280a8654e34755b33`); the synthetic artifact is
in `/tmp/auctionpro-operator-artifact` and records source revision
`b6e9eac706477d90661a520d3bb979d4efd07109`. Temporary files may be removed by the system. Next the
owner can create and inspect a new-stack change set, then execute and publish after review. The
operator publisher, HTTPS/origin verification, rollback and automated workflow remain outstanding.

The owner created CloudFormation change set `operator-preview-20261203` for new stack
`AuctionProBidderPreview`, ID `77101187-0d62-4d84-91af-a6c591c70131`, in the approved account and
region. Creation returned successfully; its status and proposed changes have not yet been inspected,
and the stack has not been executed. The owner did not provide the preceding identity or local
template-hash output. Next confirm those values and inspect the change set and stored template before
execution. No bucket, distribution or site is established by change-set creation alone.

The owner authorized the agent to run the identity, template and change-set checks. The identity
matched `devAdmin` in account `373130539423`, the local SHA-256 matched, and the stored template
matched the local template. The change set is `CREATE_COMPLETE` / `AVAILABLE`, has no service role,
and proposes exactly four additions: the preview bucket, bucket policy, CloudFront function and
distribution. It has not been executed. The owner's authorization covered the checks; agent-run
execution and publication still require explicit authorization under deployed AWS verification.

The owner subsequently authorized execution, publication and HTTPS/private-origin checks. On
2026-12-03 the agent verified `devAdmin` in account `373130539423`, rechecked the available change
set, and executed it in `ca-central-1`. Stack `AuctionProBidderPreview` reached `CREATE_COMPLETE`.
The synthetic preview is at https://d8otylmvd6o1y.cloudfront.net, distribution `E32CHFJYNW3W6N`,
with private bucket `auctionpro-bidder-preview-373130539423-ca-central-1`. The operator publisher
verified the entry, marker and all assets for revision `b6e9eac706477d90661a520d3bb979d4efd07109`
and archive SHA-256 `7f7086403cc53a51c8310b2b5ed1d6b16ac1e6286f40bee4b4f278fa2cc9018f`.
HTTPS root and a nested auction route returned the expected entry digest; HTTP redirected to HTTPS,
a missing asset returned 403, and an anonymous direct S3 request for `index.html` returned 403.
These are point-in-time synthetic preview checks, not release acceptance or a complete security
review. The retained bucket and distribution remain and may incur charges. Automated deployment,
publisher permission review, recovery and further deployed verification remain outstanding.

On 2026-12-03 the owner accepted the issue #3 criterion assessment: the design review meets
criteria 1, 2, 3 and 5, with implementation and verification tracked separately. The preview
lifecycle design now describes stop, restart, recovery, evidence preservation and deliberate
teardown for criterion 4; those operations are not exercised or authorized by the design. The
delivery proposal's opening now records the accepted review and the deployed operator-led tracer.
Scoped automated deployment permissions, repeat publication, recovery verification and teardown
remain separate work; completing the design review is not release acceptance. GitHub issue #3
was updated with all five accepted criteria, the review evidence and these limitations, and closed
as completed. The supporting local documentation changes are uncommitted.

Issue #5 already tracks implementation of the preview tracer. Its acceptance criteria and evidence
now record the initial synthetic deployment and the remaining scoped permission review, controlled
delivery, repeat-publication and recovery verification, and teardown procedure. Its cost wording
reflects spec version 0.6; a cost estimate is not a gate. Issue #5 remains open. Next select one
bounded slice from that issue for implementation and verification.

The first issue #5 permission-review slice maps the draft publisher's AWS operations to the local
candidate role and boundary in the delivery proposal. The first deployed publish used `devAdmin`,
so it did not verify scoped permissions. The named-profile script and GitHub OIDC trust have no
implemented credential bridge; effective permissions, GitHub enforcement, transfer behavior,
concurrency and recovery remain open. `npm run test:frontend-infra` passed 19 tests with the
existing baseline unused-parameter warning; `npm run typecheck:frontend-infra` passed. The README
now distinguishes the initial deployed check from unverified automation. Evidence was added to
issue #5. No AWS changes were made; the local documentation remains uncommitted. Next review the
concrete automated credential path and effective publisher permissions before enabling automation.

The draft publisher now accepts explicit temporary environment credentials with an expected STS
assumed role name, checking account and role before any write; its named-profile operator mode is
retained. At the agreed fake-AWS publisher seam, the first regression run observed that an unknown
mode was accepted and the wrong caller was not rejected; a second red run showed missing temporary
credentials were not rejected before identity lookup. Both checks pass after implementation.
`npm run test:frontend-infra` passed all 19 tests with the existing baseline unused-OAC-parameter
warning; `npm run typecheck:frontend-infra` and `git diff --check` passed. The proposal describes a
candidate GitHub OIDC action path, but no workflow or role is enabled and the role check does not
prove OIDC provenance. Effective AWS permissions, workflow and GitHub controls, artifact provenance,
repeat publication and recovery remain unverified. No deployed AWS action was run. Next review the
actual scoped role and workflow controls before preparing any deployment or deployed verification.

The local operator-to-ready template check now verifies that adding the publisher changes no
existing template resources: it adds an IAM role, inline policy, boundary parameter and publisher
output. Current operator synthesis also structurally matches the stored template reviewed for the
initial deployment. `npm run test:frontend-infra` passed 20 tests with the existing baseline
unused-OAC-parameter warning, and `npm run typecheck:frontend-infra` passed. This is a local template
comparison, not a live drift check, change set or effective-permissions test. The OIDC provider,
independent boundary and workflow controls remain to be reviewed before enabling a publisher.

Read-only GitHub checks confirmed `integration` has a single selected `main` branch rule and no
reviewer rule; `main` requires a PR and the preview check, applies to admins and blocks force
pushes/deletion, but requires zero approving reviews and does not require the check to be current
with the base branch. The only returned collaborator is the owner/admin. Actions defaults to a
read-only token; all actions are allowed and SHA pinning is not required repository-wide. The
proposal records artifact-provenance and privileged-workflow controls, with GitHub documentation
sources. These reads do not verify enforcement; no settings changed. Whether independent approval
is required remains an owner decision. Next prepare a concrete trusted-artifact workflow and verify
its controls locally; the OIDC provider, boundary and deployed permissions remain unverified.

The publisher's temporary-environment mode now requires an independently supplied expected revision
and rejects a mismatched artifact before AWS calls. The existing fake-AWS test covers the mismatch,
missing credentials, wrong role and successful synthetic publication. The first red run showed the
new expected-revision invocation was unsupported; after implementation all 20 frontend
infrastructure tests, the infrastructure type-check and `git diff --check` passed, with the existing
unused OAC parameter warning. Read-only GitHub inspection found that the latest successful main
push run `46545924441` has no retained artifact; no real artifact transfer was verified. The
proposal describes a candidate same-run build/deploy design and rerun concerns. A revision check
alone does not establish artifact provenance. No workflow or deployed resource changed. Next
implement and verify trusted same-run artifact selection and rerun behavior before any automation.
