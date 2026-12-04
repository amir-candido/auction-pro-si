# Frontend tracer delivery design

## Bidder preview tracer status - 2026-12-03

**Decision (2026-12-03):** The owner chose to move on from preview work and defer durable artifact preservation, a recovery or forward-fix rehearsal, scoped-permission verification and teardown verification. GitHub OIDC automation remains deferred. This does not change the accepted CI/CD direction for initial client deployments or authorize broader permissions, teardown or production release. The runbook and design below remain historical reference.

**Deployed:** In account `373130539423`, region `ca-central-1`, stack `AuctionProBidderPreview` serves https://d8otylmvd6o1y.cloudfront.net through distribution `E32CHFJYNW3W6N`, private bucket `auctionpro-bidder-preview-373130539423-ca-central-1` and a CloudFront router. Stack `AuctionProBidderPreviewOac` manages OAC `EW61BKQ768Z18`. This is the operator-stage stack: the initial publish used `devAdmin`; no publisher role or GitHub OIDC workflow was deployed. Resources were created during deployment on 2026-12-03; subsequent local review did not change AWS resources.

**Evidence recorded:** The [historical handoff](../evidence/cross-cutting/handoff-history-2026-12-03.md) records the initial HTTPS and deep-link entry digest, HTTP redirect, missing-asset and direct-S3 403 checks, and publisher verification of entry, marker and assets. Deployed revision `b6e9eac706477d90661a520d3bb979d4efd07109` has archive SHA-256 `7f7086403cc53a51c8310b2b5ed1d6b16ac1e6286f40bee4b4f278fa2cc9018f`. OAC import and drift were checked. These are point-in-time checks, not release acceptance.

**Status:** The operator-led synthetic preview was deployed and republished; evidence follows. The owner has chosen not to pursue the remaining preview verification now. Issue #5 was closed as not planned at the owner's request; its deferred acceptance criteria are unverified and the tracer is not claimed as release-ready. The browser banner has not been visually checked.

**Deferred from this milestone:** OIDC provider, publisher boundary and role deployment, privileged GitHub workflow, artifact-selection logic, and their security review. Run `46545924441` had no retained artifact when inspected; CI contains an upload step, but successful retention has not been demonstrated for that run. Before automation, demonstrate a retained trusted artifact and review environment approvals, workflow protections and action pinning. Local ready-stage templates are not deployed or approved. Budget currency and actual spend remain unverified; the owner removed cost estimation as a deployment gate.

**Working tree:** clean at the start of this review. Revision-check work is already committed as `493f4f0`; it is a local check, not proof of artifact provenance. Preserve it pending deliberate review; no revert or new commit is implied.

### Repeat-publication evidence - 2026-12-03

With explicit session authorization, the agent verified STS identity `devAdmin` in account
`373130539423`, region `ca-central-1`. At approximately 21:25 UTC, `curl -sS -i` against the
CloudFront root and `/auctions/123` returned 200 HTML containing the disconnected-preview banner;
`/assets/does-not-exist.js` returned 403 XML, and anonymous direct S3 access to `index.html`
returned 403. `/version.json` returned the recorded revision and archive digest. A browser visual
check could not run because the browser access host was unavailable; HTML content is not visual proof.

At approximately 21:27 UTC the following repeat publication exited 0 and reported verified preview
`b6e9eac706477d90661a520d3bb979d4efd07109` and archive SHA-256
`7f7086403cc53a51c8310b2b5ed1d6b16ac1e6286f40bee4b4f278fa2cc9018f` after the publisher's
entry, marker and asset byte checks and invalidation. This rewrote preview objects and created a
CloudFront invalidation. The artifact was verified locally against the recorded digest first.

```sh
node infrastructure/frontend/bidder-web/deploy.mjs /tmp/auctionpro-operator-artifact auctionpro-bidder-preview-373130539423-ca-central-1 E32CHFJYNW3W6N https://d8otylmvd6o1y.cloudfront.net 373130539423 devAdmin
```

Repeat publication is not a recovery rehearsal; the owner has deferred a distinct known-good artifact and a recovery or forward-fix rehearsal. The artifact in `/tmp` is temporary. Effective scoped
permissions, lock recovery, concurrent publishers, and teardown remain unverified. Issue #5 was later
closed as not planned; its controlled-delivery and scoped-permissions criteria were deferred.

## Bidder preview operator runbook

These commands target synthetic preview account `373130539423`, region `ca-central-1`, profile `devAdmin`. The operator runs deployed AWS and endpoint commands under the repository's AWS policy. Confirm the target and non-root identity before every session; stop on a mismatch. Repeat publication changes S3 objects and creates a CloudFront invalidation, with possible charges. Teardown is destructive and requires separate authorization and a data-preservation decision. Do not run the teardown merely because it is documented.

### Capture verification evidence

Record UTC timestamp, operator, command, result and any failure in issue #5 once access is available. Avoid credentials and sensitive data. Previous evidence is in the [historical handoff](../evidence/cross-cutting/handoff-history-2026-12-03.md); these checks add current evidence rather than replacing it.

```sh
date -u '+%Y-%m-%dT%H:%M:%SZ'
aws sts get-caller-identity --profile devAdmin --region ca-central-1
curl -sSI https://d8otylmvd6o1y.cloudfront.net/
curl -sSI https://d8otylmvd6o1y.cloudfront.net/auctions/123
curl -sSI https://d8otylmvd6o1y.cloudfront.net/assets/does-not-exist.js
curl -sSI https://auctionpro-bidder-preview-373130539423-ca-central-1.s3.ca-central-1.amazonaws.com/index.html
curl -fsS https://d8otylmvd6o1y.cloudfront.net/version.json
```

Expect HTTPS 200 HTML for root and the deep-link response, a 403 or 404 for the missing asset without HTML fallback, and 403 for anonymous direct S3 access. Compare the version response with the artifact manifest, not just the current Git HEAD. Open both routes in a browser and record whether the disconnected synthetic preview banner is visible; headers alone cannot establish this.

The original artifact currently exists at `/tmp/auctionpro-operator-artifact`, which is temporary and may disappear. Before reuse, check its manifest and archive digest against the status snapshot above, and preserve both files in an operator-controlled location outside temporary storage. The publisher performs further archive and entry checks. Do not substitute a freshly built artifact and call it the same artifact.

```sh
cat /tmp/auctionpro-operator-artifact/manifest.json
sha256sum /tmp/auctionpro-operator-artifact/preview.tar.gz
node infrastructure/frontend/bidder-web/deploy.mjs /tmp/auctionpro-operator-artifact auctionpro-bidder-preview-373130539423-ca-central-1 E32CHFJYNW3W6N https://d8otylmvd6o1y.cloudfront.net 373130539423 devAdmin
```

Run from the repository root only after identity, digest and target match. Capture the publisher's result, including its byte verification. If the artifact is missing or fails validation, stop and record the gap. A same-artifact repeat is not a rollback rehearsal: identify and verify a distinct known-good artifact and republish it, or agree and exercise a forward-fix rehearsal under issue #5's acceptance criteria. If neither is available, record the gap; do not claim recovery was verified. A failed publish can leave mixed content; follow the lock and recovery guidance in the [hosting README](../../infrastructure/frontend/bidder-web/README.md).

### Teardown preparation - do not execute without authorization

1. Verify identity and inventory stack resources and live associations. Preserve the artifact, manifests and evidence outside the resources to be deleted. Confirm no publisher is active and inspect any publication lock. The router's physical ID must be discovered from the stack; do not guess it.

   ```sh
   aws cloudformation list-stack-resources --stack-name AuctionProBidderPreview --profile devAdmin --region ca-central-1
   aws cloudformation list-stack-resources --stack-name AuctionProBidderPreviewOac --profile devAdmin --region ca-central-1
   aws cloudfront get-distribution --id E32CHFJYNW3W6N --profile devAdmin --region ca-central-1
   aws s3api list-object-versions --bucket auctionpro-bidder-preview-373130539423-ca-central-1 --profile devAdmin --region ca-central-1
   ```

2. Agree which objects, object versions and evidence to retain and obtain specific authorization for deletion. Inspect stack deletion policies and dependencies: the bucket and distribution are retained, and the distribution can still reference the router and OAC. Review a resource-by-resource deletion plan and any required stack changes before taking action.
3. Disable distribution `E32CHFJYNW3W6N`, wait for deployment, then delete that exact distribution using its current configuration and ETag. Verify it is gone before removing the router or OAC. Preserve all unrelated distributions and OACs.
4. Reconcile `AuctionProBidderPreview` and remove its remaining managed router and bucket policy in a reviewed order. Handle retained bucket `auctionpro-bidder-preview-373130539423-ca-central-1` and its object versions only as authorized; verify the bucket's ownership and contents before any removal.
5. Confirm OAC `EW61BKQ768Z18` has no remaining associations, then reconcile `AuctionProBidderPreviewOac` and its retained OAC before any authorized removal. Inspect the dedicated IAM roles `/auctionpro/bidder-preview/oac-creator`, `/auctionpro/bidder-preview/oac-execution` and `/auctionpro/bidder-preview/oac-import-operator`, their policies, trust and remaining uses; decide separately whether to retain or delete each. Do not delete shared bootstrap resources.
6. Verify final stack and resource inventories, account for retained resources and preserve dated teardown evidence. Exact mutating commands require a fresh inventory and reviewed deletion plan; they are intentionally not inferred from historical state.


The owner reviewed and accepted the delivery contract and dependency-aware breakdown for issue
#3 on 2026-12-02, subject to the open implementation and verification work recorded below. The
operator-led synthetic preview was deployed on 2026-12-03 with separate authorization. Candidate
permissions and staged deployment approaches in this document are not automatically approved for
use. Deployed AWS actions continue to require the identity and authorization checks in AGENTS.md.
The selected CDK language is TypeScript, the origin region is `ca-central-1`, and the owner stated
a $50 monthly budget with currency unspecified; cost estimation is not a deployment gate.

## Preview lifecycle design - 2026-12-03

The current synthetic preview is `AuctionProBidderPreview` in account `373130539423`, region
`ca-central-1`: bucket `auctionpro-bidder-preview-373130539423-ca-central-1`, distribution
`E32CHFJYNW3W6N` and its CloudFront router. The separately managed `AuctionProBidderPreviewOac`
stack contains OAC `EW61BKQ768Z18`. Temporary OAC import roles also exist; determine their
ownership and remaining use before changing them. Preserve unrelated distributions, OACs, roles
and shared resources. The bucket and distribution have retain policies and can outlive the stack.

**Stop and restart.** For a temporary stop, an operator can review and disable the preview
distribution, wait for propagation and verify that the preview is no longer served. Disabling the
distribution does not delete the bucket, objects, OAC or other resources and does not guarantee
zero charges. Before restart, inspect the stack and live configuration, confirm the retained
artifact and target identity, re-enable the distribution through a reviewed infrastructure change,
wait for propagation, then verify HTTPS, the expected version and asset bytes, routing and direct
origin denial. Reconcile any out-of-band configuration change with CloudFormation; do not assume
the template reflects a manual disable or enable. This is a design, not an exercised runbook.

**Recovery and teardown.** Preserve the approved artifact, manifest, revision, digests, stack and
resource identifiers, change-set and verification evidence outside resources selected for deletion.
Record any retained object versions and confirm no publisher is active; an uncertain lock requires
inspection before deliberate removal. For recovery, republish a verified known-good artifact through
the reviewed publication sequence and verify the served bytes; if recovery fails, treat the preview
as untrusted. For deliberate teardown, inventory the actual stack, retained resources, associations
and roles first. Review and authorize the exact resource-by-resource sequence: disable and delete
the preview distribution after propagation, handle the retained bucket and its object versions only
after an explicit data-preservation decision, and remove the preview router, OAC and dedicated roles
only after confirming they have no remaining associations or uses. Reconcile retained resources and
stack state throughout; never delete a shared bootstrap resource or unrelated account resource as
part of preview cleanup. Verify the resulting inventory and retain the evidence. Teardown is
destructive, is not exercised by this design, and needs separate authorization.

## First tracer

Deploy the disconnected bidder preview containing synthetic data through CloudFront from a private
S3 origin. Use a standard S3 origin with origin access control, S3 Block Public Access and a bucket
policy scoped to the distribution. The owner selected the CloudFront-provided hostname and its
default HTTPS certificate for this frontend, superseding `auctionpro.dreadlocksbycrochet.ca`.
The disconnected tracer needs no custom DNS record or custom viewer certificate. CloudFront is
a global service; choosing a Canadian origin does not establish Canadian-only delivery or data
residency.

Use a small TypeScript CDK application and CloudFormation stack for the integration tracer. The
exact stack boundaries, resource names, tags, cache policies and permissions need
review. Keep frontend public artifacts separate from private proof and database storage. Apply
installation isolation when adapting this design to client environments.

The owner selected `api.dreadlocksbycrochet.ca` for the future API on EC2. This does not add an
API or EC2 instance to the first tracer. Before connecting it, review direct-to-EC2 HTTPS and
certificate issuance and renewal, cross-origin browser access and host validation, network controls,
and DNS ownership and permissions. An HTTPS frontend cannot call a plain HTTP API from the browser.
The existing domain uses Route 53; preserve the website and its DNS records, and resolve any
conflicting API record with the owner before changing it. Production hostname use remains undecided.

## Build and delivery

GitHub Actions checks pull requests and the shared branch. After the delivery design is approved,
build a versioned frontend artifact from a known revision, retain its identity and deploy the same
artifact to integration. Record the commit and artifact identity in the deployment and expose a
non-sensitive deployed version for a safe smoke check. The deployment must fail visibly if the
expected version is not served. Plan immutable hashed assets, appropriate entry-point caching and
an explicit invalidation or cache-expiry strategy. Retain a known-good artifact and document a
rollback or forward fix without silently overwriting evidence. Promotion to a client installation
requires a separate release decision and separately scoped permissions.

## Identity and change control

Propose GitHub OIDC for short-lived credentials, constrained to the repository and integration
deployment context. Restrict the integration role to the operations and resources the reviewed
tracer actually needs; it cannot deploy a client installation. Bootstrap and CloudFormation
execution roles also require explicit permission and trust review: the standard CDK bootstrap
execution role defaults to administrator access. Review synthesized templates and proposed changes
before deployment. No application secrets are needed for the disconnected preview; later secret
delivery is a separate reviewed design.

Deployed AWS verification remains user-operated by default. Following design review, the agent
prepares commands and the operator approves the account, region and non-root profile, verifies
identity, and runs them unless explicitly instructing the agent otherwise in that session.

## Cost and lifecycle

On 2026-12-02 the owner removed the cost-review requirement from the first-release spec. A cost
estimate is not a provisioning gate. The preliminary scenario below is incomplete and is not a
verified price. Document resource identification, ownership, stop/restart options and deliberate
teardown, including evidence preservation and treatment of retained S3 objects. CloudFront and
other services can continue to incur charges even when nobody is actively using the preview.

## Open decisions and verification

- Before future API work, confirm the authoritative
  hosted zone, account ownership and DNS change process without affecting the existing website.
- Confirm region and any data-location requirements; verify service availability.
- Review the exact bootstrap and deployment permissions, artifact retention, caching and failure
  recovery, including a safe smoke test and a repeatable teardown plan.
- Validate CDK synthesis and the generated resource policies locally, then verify the actual
  deployment and cleanup in the synthetic environment after review.

Sources: [CloudFront access to S3](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html),
[CloudFront certificate requirements](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html),
[CDK deployment security](https://docs.aws.amazon.com/cdk/v2/guide/best-practices-security.html),
[GitHub OIDC for AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws).

## Design review - 2026-11-30

The following is a versioned review draft, not an accepted specification. Issue #2's preview CI
passed on a pull request and main; deployment is not yet implemented. The issue body could not be
retrieved from GitHub in this environment and must be reconciled when access is available.

### DNS, region and certificate

- Recommend `ca-central-1` for the S3 origin in the separate non-production account, as accepted
  by the owner. CloudFront is global; this is not a Canadian-only delivery or
  data-residency guarantee. The initial frontend uses CloudFront's default certificate.
- Before configuring the future API, determine the publicly authoritative zone, its account and
  whether `api.dreadlocksbycrochet.ca` already has records. Do not replace existing records,
  modify the apex or `www`, transfer the zone, or alter existing name servers. Resolve any conflict
  with the owner before changing anything.
- If the zone is in another account, an operator-managed API record is a candidate that avoids
  granting the integration deployment role access to the existing website's DNS. Certificate
  issuance, validation and renewal depend on the eventual API TLS design and need separate review.
  No new hosted zone or delegation is assumed.
- Record the pre-change DNS state and verify the existing website before and after a change. A
  rollback restores only the specific API records to their prior state. The site is public and
  synthetic; it must be visibly identified as a disconnected preview, not a real auction.

### Artifact, routing and permissions

- Recommend a reviewed infrastructure change path separate from an application artifact delivery
  role. GitHub OIDC trust should limit repository and approved deployment context, and deployment
  concurrency should prevent two uploads interleaving. Infrastructure permissions, CDK bootstrap
  trust and CloudFormation execution permissions require their own explicit review; do not accept
  the default administrator execution policy without review. Pull requests do not receive deploy
  credentials. AWS-side changes and their verification are operator-run by default.
- The bidder uses `BrowserRouter`; direct navigation and refresh of routes such as `/auctions/...`
  must serve the app shell. Choose and test a narrowly scoped rewrite for navigation routes. Missing
  JS, CSS and other assets must remain errors, not successful HTML responses. Root, a deep link,
  unknown route, and a nonexistent asset are deployment smoke checks.
- Publish immutable hashed assets before the short-cached entry document and version marker; retain
  assets needed by existing browser sessions. Invalidation, failure ordering, artifact integrity,
  immutable artifact retention, rollback and the version smoke test must be specified before code.
  A version check must fetch fresh content and compare it with the expected artifact identity.
- The public preview needs no production data or secrets. Private S3 with OAC and Block Public
  Access is required. Review source and synthesized templates, including IAM, S3 policy, TLS,
  caching, deletion behavior and DNS scope. A synthetic deployed smoke test is distinct from local
  CDK assertions and from release acceptance.

### Cost estimate - preliminary and incomplete

Planning scenario, not a forecast: 1 GB total S3 Standard storage including
retained artifacts, 10 GB CloudFront transfer to viewers, 100,000 HTTPS requests, 20 deployments,
and 20 invalidation paths. The owner does not know expected usage. Origin request counts, deployment upload counts, log retention and
GitHub usage still need measurement. Currency is USD; taxes excluded. Do not treat this as a
total estimate or provisioning approval. The owner stated a $50 monthly budget without specifying
currency; the budget scope and currency must be confirmed before a cost comparison.

| Component | Preliminary estimate or outstanding input |
| --- | --- |
| S3 storage | Approximately $0.025/month for 1 GB at an independently published `ca-central-1` rate; the current AWS regional rate is unverified. Requests and bootstrap storage are extra. |
| CloudFront | Pay-as-you-go allowances are published as 1 TB transfer and 10 million requests monthly, shared as applicable; account or organization consumption and eligibility are unknown, so do not assume a $0 bill. Price viewer geography and usage outside allowances. A separate Free flat-rate plan exists with different eligibility, usage limits and behavior; evaluate it before selecting a pricing model. |
| Invalidations | First 1,000 paths per account per month are free under pay-as-you-go; shared account usage and the selected pricing model matter. |
| Route 53 | The frontend tracer uses the CloudFront hostname and needs no DNS record. |
| Certificates | The frontend uses CloudFront's default certificate. |
| Other | S3 requests, retained bootstrap assets, logging, GitHub Actions minutes/artifacts, alarms and any tax remain to be estimated. No reliable total or per-deployment price is yet available. |

Cost control proposal: use a monthly AWS Budgets alert for the agreed account scope, with actual
and forecast notifications before the ceiling. AWS says monitoring and notifications without
actions are free. Budget notifications are delayed and do not cap spending; verify the recipient,
currency, billing scope and response procedure before creating one. GitHub charges, where
applicable, are outside an AWS budget. Public traffic can exceed the planning scenario. Sources:
[AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/),
[AWS Budgets update frequency](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html),
[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

Sources: [AWS CloudFront pricing](https://aws.amazon.com/cloudfront/pricing/),
[AWS invalidation pricing](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/PayingForInvalidation.html),
[AWS Route 53 alias pricing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html),
[AWS ACM pricing](https://aws.amazon.com/certificate-manager/pricing/),
[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions),
[indicative regional S3 rates](https://cloud-credits.org/prices/s3/ca-central-1).

### Concrete delivery contract - draft 0.1, 2026-12-02

The owner reviewed and accepted this delivery contract and the breakdown on 2026-12-02, subject
to the unresolved details stated below. The current bidder app is a Vite build using React Router's
`BrowserRouter`; CI runs `npm ci`, the bidder build and sample-catalogue tests alongside staff
checks. Its sign-in, registration and bid actions are simulations. Public delivery must clearly
identify the whole application as a disconnected synthetic preview, including on direct deep links.

**Routing.** On viewer requests, rewrite `/` and known application navigation paths to
`/index.html` using a small CloudFront Function. Match the actual route shapes for `/login`,
`/signup`, `/account`, `/account/details`, `/my-auctions`, `/invoices`, `/invoices/:invoiceId`,
`/registration-examples`, `/auctions/:auctionId`, `/auctions/:auctionId/register`,
`/auctions/:auctionId/lots` and `/auctions/:auctionId/lots/:lotId`. Treat path parameters as one
nonempty segment. Do not rewrite `/assets/`, files or arbitrary unmatched paths; missing assets and
unmatched paths must return an error instead of HTML with a successful status. An unknown ID within
a recognized route may render the app's not-found page. For the current preview, path parameters
containing a literal dot or space are treated as file-like paths and are not rewritten. Preserve query strings and test both
normal navigation and refresh. Review this route list when application routes change.

**Artifact and publication.** A successful CI run produces one archive of the bidder build plus a
manifest identifying its source commit and cryptographic digest. A deployment consumes that exact
archive, verifies its digest, and uploads content-hashed assets before the entry document. Keep
prior hashed assets so existing sessions and rollback do not break. Serve hashed assets with long
immutable caching; serve the entry document and version marker with short or no caching, with
CloudFront policy consistent with their headers. After publishing the entry document and marker,
invalidate the affected entry and marker paths and wait for completion. Publication is not atomic:
a failed or interrupted upload must be reported as failed, and the operator must be able to rerun
the same artifact or restore a known-good artifact. Do not claim success from marker identity alone:
fetch fresh entry and marker, verify expected identity, and check representative referenced assets.
The manifest definition must avoid a self-referential digest and be specified in the implementation
issue. Retention period and precise version-to-entry binding remain review items.

The local foundation uses a separate cache behavior for `assets/*` and disables caching for the
entry and marker. The local draft packages the archive with a commit marker in the entry HTML;
its external manifest includes SHA-256 hashes of the archive and entry, avoiding self-reference.
CI retains artifacts for 30 days, so a known-good copy must be preserved separately before expiry
when needed for rollback. Digest checks do not authenticate a manifest or its origin. The draft
publisher and its scoped permissions, serialization and deployed behavior remain to be reviewed
and verified before deployment; local tests alone do not satisfy the delivery contract.

The draft publisher serializes cooperating invocations with a conditional S3 lock held until the
viewer checks finish. A process interruption or uncertain AWS response can leave the lock; recovery
requires confirming no publisher is active before an operator removes it. Direct writes and other
deployment tools can bypass this coordination. Restrict and coordinate all writers; verify lock
behavior with AWS before relying on it. A local fake-AWS test restores the previous artifact after
a marker upload failure, but does not demonstrate deployed recovery.

**Identity and infrastructure.** The proposed CDK stack creates the private S3 origin, public
CloudFront distribution with OAC and default HTTPS certificate, and routing function. Block public
bucket access and grant CloudFront read access only for the intended distribution. Do not create
the API, database, DNS records or application secrets in this tracer. Separate the operator's
reviewed infrastructure-change path from an artifact publisher role. The latter can upload only
the intended preview objects and invalidate only the target distribution; limit GitHub OIDC trust
to the repository and approved deployment context. Pull requests receive no AWS deploy identity.
Review actual CDK bootstrap, CloudFormation execution and publisher policies as synthesized;
do not assume the standard administrator execution role is acceptable. Serialize deployments.

Local review: the publisher trust limits OIDC audience and repository integration environment,
but that subject does not constrain branches. Review GitHub environment protections and the
pre-existing OIDC provider. The role can write the preview objects, invalidate/read the one
distribution and read/write/delete the one lock object. Its mutable-object grants cannot enforce
cooperative locking. The publisher's temporary environment credential mode is locally tested;
no workflow currently connects it to the OIDC role.
AWS documents that the default CDK CloudFormation execution role uses AdministratorAccess without
a permissions boundary; choose and review a suitably scoped execution policy and boundary before
bootstrap rather than relying on that default. The actual account bootstrap state, deployer and
execution policies, service permissions and role-passing constraints remain unverified.
See [AWS CDK security guidance](https://docs.aws.amazon.com/cdk/v2/guide/best-practices-security.html)
and [S3 conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html).

#### Publisher permission review - 2026-12-03

The deployed operator stack has no publisher role and used `devAdmin` for the first publication.
The proposed role is present only in the local full and ready templates. Comparing its policy with
`deploy.mjs` gives this static mapping, not proof of effective permissions:

| Publisher operation | Candidate permission and target |
|---|---|
| Check the selected distribution and origin | `cloudfront:GetDistribution` on the preview distribution |
| Create assets; read an existing asset on a conditional-write conflict | `s3:PutObject` and `s3:GetObject` on the preview bucket's `assets/*` |
| Publish entry and version marker | `s3:PutObject` on `index.html` and `version.json`; the candidate also allows `s3:GetObject` for these keys |
| Acquire and release the cooperative lock | `s3:PutObject` and `s3:DeleteObject` on `control/publish.lock`; the candidate also allows `s3:GetObject` for inspection |
| Invalidate and wait for invalidation | `cloudfront:CreateInvalidation` and `cloudfront:GetInvalidation` on the preview distribution |

The script also calls STS `GetCallerIdentity` and reads public HTTPS responses. The initial
publication with `devAdmin` cannot prove the candidate actions suffice under a restricted role,
including AWS CLI transfer behavior. The candidate boundary limits identity permissions only; it
does not grant access or by itself establish the effect of other applicable policies. Its trust
targets the GitHub `integration` environment. The script also supports temporary environment
credentials with an expected assumed role and account; this path has only been exercised with a
fake AWS CLI. No workflow currently obtains those credentials or assumes the role. The existing CI job has
read-only repository permission and no deployment step. GitHub protection settings have been read
back, but effective enforcement and administrators' access require review. The lock is cooperative:
the role's object writes do not enforce use of the lock by other writers.

Before enabling automated delivery, review the actual target IDs, publisher and boundary policies,
trust, workflow credential path and all other effective grants; verify intended operations and
denials under the actual identity. Review infrastructure role lifecycle and service-role access
separately. A missing or failed permission check is a blocker, not a reason to broaden access.
No role, policy, workflow or AWS resource was changed by this local review.

The candidate GitHub credential path uses the AWS-maintained
[credentials action](https://github.com/aws-actions/configure-aws-credentials) to request an OIDC
session and expose temporary credentials to a dedicated deployment job. That job would require
`id-token: write`, the protected `integration` environment, a reviewed exact role and allowed
account, and an action pinned to a reviewed immutable revision. It would invoke the publisher's
`--environment EXPECTED_ROLE_NAME EXPECTED_REVISION` mode. The publisher checks the artifact
revision before AWS calls and checks the returned STS account and assumed role name, which
establishes the caller identity but does not independently prove how it assumed
the role. Do not write credentials to an AWS profile or print them. Artifact provenance, job
trigger, environment enforcement, action version and actual effective permissions must be reviewed
and tested before this candidate becomes a deployment workflow.

#### GitHub workflow control review - 2026-12-03

Read-only GitHub API checks found the public repository's default branch is `main`. The
`integration` environment has selected deployment branches and one branch rule, `main`; its
returned protection rules contain no reviewer rule. Branch protection requires a pull request and
the `Build and check previews` status, applies to administrators, and disallows force pushes and
deletion. It requires zero approving reviews and the status check is not strict about being current
with the base branch. No additional active branch rules were returned. The sole collaborator
returned was the repository owner with admin access. GitHub Actions defaults to a read-only token,
does not allow Actions to approve pull requests, and currently permits all actions without a
repository-wide requirement to pin them to commit SHAs. These are point-in-time configuration
reads; they do not demonstrate enforcement or restrict what an administrator can change.

The candidate deployment job must be reviewed as privileged code. Grant `id-token: write` only to
that job, use `integration`, pin the AWS credential action to a reviewed full commit SHA, and do not
execute pull-request code or trust a pull-request artifact. Tie the deployed artifact to the
successful trusted build's repository, workflow, run, source branch and revision; verify its archive
digest and entry binding, and retain the original artifact. A digest from the same artifact does not
independently prove provenance. GitHub's environment branch rules evaluate the deployment run's
`GITHUB_REF`; they alone do not establish the source or trustworthiness of a downloaded artifact.
Review trigger semantics and any `workflow_run` artifact source before enabling the workflow. See
[GitHub environment rules](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
and [GitHub secure workflow guidance](https://docs.github.com/en/actions/reference/security/secure-use).
No GitHub settings were changed in this review. Whether independent approval is required remains
an owner decision; environment enforcement, artifact provenance and action pinning still need a
concrete implementation and verification.

One candidate avoids a separate `workflow_run` trigger: a deployment job in the same `main` push
run depends on the successful build job and retrieves that run's artifact by its exact run ID and
attempt. It supplies the push revision independently as `EXPECTED_REVISION`. The job must verify the
retrieved artifact belongs to the intended run and attempt, and must prevent untrusted pull-request
code or artifacts from reaching the privileged job. A rerun can change the attempt, so artifact
selection and missing-artifact handling require explicit tests. The current `Preview CI` run
`46545924441` is a successful main push but its artifact listing was empty on 2026-12-03; it cannot
serve as evidence for a live artifact transfer. This is a candidate, not an enabled workflow. The
publisher's revision check catches a mismatch but cannot authenticate the artifact or workflow.

#### Operator-to-publisher template comparison - 2026-12-03

Local synthesis of the current operator template structurally matched the stored template reviewed
for the initial preview deployment. A synthesized-template test compared operator and ready stages
with the same account, region and stack ID: the ready stage adds an IAM role and inline policy,
the required boundary parameter and the publisher ARN output, with all other template content
unchanged. This supports review of the existing-stack transition, but it is not a CloudFormation
change set, a live drift check, or evidence of effective permission. It does not create the GitHub
OIDC provider or the independently administered boundary. Verify those dependencies and inspect the
actual change set, role trust, grants, boundary and denial cases before enabling any publisher.

#### Local permission and bootstrap review - 2026-12-02

This is a review proposal, not a validated IAM policy or permission to bootstrap. The local
`AuctionProBidderPreview` synthesis uses region `ca-central-1` and an unresolved account. It
contains an S3 bucket and policy, a CloudFront function and distribution,
and an IAM publisher role with an inline policy. The bucket is retained on stack deletion. The
distribution now requires a separately managed origin access control ID; the preview stack does
not create the OAC. Its parameter validates format, not the resource's ownership or configuration.
The assembly uses the default `hnb659fds` bootstrap qualifier, references its deploy, file-publishing,
lookup and CloudFormation execution roles, and has a file asset for the template. It contains no
Docker image asset. The current local bootstrap template also defines an image-publishing role and
other shared resources; their presence does not mean this stack needs image publication. Review
the actual existing bootstrap before any update, since it may serve other stacks.

The locally installed CDK bootstrap template grants its deployment role CloudFormation create,
update, execute, delete and rollback actions on `*`, plus CloudFormation read access and other
permissions. It trusts the same account subject to IAM authorization. Supplying a scoped
`CloudFormationExecutionPolicies` policy limits the separate execution role; it does not narrow
the deployment role's own permissions or prevent its use of an existing stack service role.
Before bootstrap, review a concrete containment mechanism for the deployment role and the
principals allowed to assume it, including access to existing stacks and rollback. A customized
bootstrap template or separately administered permissions boundary may be options, but neither
is established or approved here. Inspect the exact template and effective permissions, and test
denial cases; do not assume the standard bootstrap is preview-scoped.

| Identity or component | Proposed minimum responsibility and review |
| --- | --- |
| Bootstrap operator | Separately reviewed, time-limited authority to create or update the bootstrap stack and its IAM resources. Inspect an existing bootstrap, its users, version, trust and execution policies first; never assume it is dedicated to this preview or change it implicitly. No cross-account trust is needed for the proposed same-account operator path. |
| Infrastructure deployer | A named, non-root operator profile, with permission to use only the reviewed CDK deploy and file-publishing path and the intended CloudFormation stack. Review lookup permissions only if required. Limit passing the execution role to CloudFormation. Restrict who can create or update this stack: AWS notes that stack operators can use its existing service role even without a fresh `iam:PassRole` grant. |
| CloudFormation execution role | A customer-managed policy and suitable boundary scoped to this stack's reviewed resources and lifecycle, separate from publisher permissions. S3 bucket creation and bucket-policy management, CloudFront function, origin access control and distribution lifecycle, and the publisher IAM role and inline policy need explicit review. Include the read, tagging, update and cleanup operations actually required by CloudFormation, and account for retained buckets and rollback. Do not infer a complete action list from the template alone. |
| Publisher | Existing synthesized GitHub OIDC role: object access to the three preview paths and the lock, plus distribution-specific inspection and invalidation. Its trust has an exact repository/environment subject and `sts.amazonaws.com` audience. Verify the actual provider and integration environment protection, branch restrictions and who can modify workflows or approve deployments. PR CI has no deployment job or `id-token: write` grant. |
| Human publisher | The draft CLI requires an explicit named AWS profile, but the synthesized role trusts GitHub OIDC only. For the operator-led tracer, prepare a separate, reviewed non-root human identity with the same narrowly scoped publishing actions, rather than assuming the existing GitHub trust lets a human use it. Restrict other object writers and require the same lock procedure. The precise identity and grants are not yet configured or verified. |

The execution role needs additional guardrails. AWS's [CloudFront authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudfront.html)
shows that creation of distributions, functions and origin access controls does not support a
resource ARN, so those actions require `Resource: "*"` if granted. Scope supported operations to
the intended resources, use supported request-tag conditions where effective, and review creation
permissions separately. The publisher role name and distribution ID are not known from this
account-independent synthesis; a policy claiming exact resource-level restrictions
must resolve the creation and replacement lifecycle first. Creating a role and editing its inline
policy can confer more authority than intended: constrain the permitted role and require a reviewed
permissions boundary that cannot be removed or modified by the execution role. A boundary on the
execution role alone does not automatically constrain the separate publisher role. Also control
who can alter the execution policy, boundary, stack template, bucket policy and role trust.

##### Candidate policy design - not ready to attach

The following is a concrete review target for a dedicated preview, not a complete deployable
execution policy. `ACCOUNT`, `PREVIEW_BUCKET`, `DISTRIBUTION_ID`, `PUBLISHER_ROLE_NAME` and
`BOUNDARY_NAME` stand for values to be verified in the target account. They are not literal IAM
policy variables. Account-specific resource names and replacement procedures must be resolved
before creating an enabling policy. The local stack requires a `PublisherBoundaryArn` parameter
and attaches that boundary to the publisher role. The parameter only checks the ARN shape; it does
not establish that the policy belongs to the approved account, is properly administered or has the
intended contents. The execution policy must require the exact reviewed ARN independently.

The proposed publisher boundary, once the actual bucket and distribution are known, has the
following maximum permissions. It can also inform the separate operator publisher policy; a
boundary does not itself grant permissions. The action set matches the current synthesized
publisher policy and script. Replace the placeholders only after reviewing actual resources:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject"],
      "Resource": [
        "arn:aws:s3:::PREVIEW_BUCKET/assets/*",
        "arn:aws:s3:::PREVIEW_BUCKET/index.html",
        "arn:aws:s3:::PREVIEW_BUCKET/version.json"
      ]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::PREVIEW_BUCKET/control/publish.lock"
    },
    {
      "Effect": "Allow",
      "Action": ["cloudfront:GetDistribution", "cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"],
      "Resource": "arn:aws:cloudfront::ACCOUNT:distribution/DISTRIBUTION_ID"
    }
  ]
}
```

For the execution role's IAM portion, a candidate creation grant is limited to the one publisher
role and requires the separately administered boundary at creation:

```json
{
  "Effect": "Allow",
  "Action": "iam:CreateRole",
  "Resource": "arn:aws:iam::ACCOUNT:role/auctionpro/bidder-preview/PUBLISHER_ROLE_NAME",
  "Condition": {
    "StringEquals": {
      "iam:PermissionsBoundary": "arn:aws:iam::ACCOUNT:policy/BOUNDARY_NAME"
    }
  }
}
```

Other role lifecycle actions must also be constrained to that role and, where supported, the same
boundary; protect the boundary policy and its versions from the execution and publisher roles.
Do not grant boundary removal. Restrict modification of the role's trust and inline policy to the
reviewed stack and operator process; a boundary limits permissions but does not itself constrain
who may assume a role. Review role recreation, updates and rollback. AWS documents the applicable
conditions in its [IAM authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_iam.html).
The locally synthesized role now uses the dedicated `/auctionpro/bidder-preview/` IAM path. This
supports narrower role-resource policies but does not itself deny access or limit other principals.
Its generated role name still needs a reviewed creation and replacement scope. A change to an
existing role's path requires replacement; review any future deployed change before applying it.

Candidate CloudFormation execution-policy action groups to review against the actual provider
lifecycle are:

| Resource | Candidate actions and intended scope | Open work |
| --- | --- | --- |
| S3 origin | `s3:CreateBucket`, `s3:GetBucketLocation`, `s3:GetBucketPublicAccessBlock`, `s3:PutBucketPublicAccessBlock`, `s3:GetBucketPolicy`, `s3:PutBucketPolicy`, `s3:DeleteBucketPolicy`; scope bucket operations to the approved preview bucket. | Confirm all provider read, tagging, rollback and deletion actions actually needed. The local template uses an account- and region-derived name; inspect any existing bucket with that name and review the fixed-name replacement procedure. Retention and later object deletion need a separate operator decision. |
| CloudFront function | `cloudfront:CreateFunction` on `*`; `cloudfront:DescribeFunction`, `cloudfront:GetFunction`, `cloudfront:UpdateFunction`, `cloudfront:PublishFunction`, `cloudfront:DeleteFunction` on the approved function ARN. | Verify handler and tag actions, including `AutoPublish`, and name/replacement constraints. |
| CloudFront distribution | `cloudfront:CreateDistribution` on `*`; `cloudfront:GetDistribution`, `cloudfront:GetDistributionConfig`, `cloudfront:UpdateDistribution`, `cloudfront:DeleteDistribution` on the approved distribution ARN. | The distribution ID is assigned at creation; review how the initial role can complete creation and rollback before exact-ID permissions are possible. Review required tagging and managed cache-policy reads. |
| Origin access control | `cloudfront:CreateOriginAccessControl` on `*`; `cloudfront:GetOriginAccessControl`, `cloudfront:GetOriginAccessControlConfig`, `cloudfront:UpdateOriginAccessControl`, `cloudfront:DeleteOriginAccessControl` on the approved OAC ARN. | The OAC ID is assigned at creation, and AWS lists no tag condition for these actions. Initial creation, rollback and replacement require explicit containment and review. |
| Publisher IAM role | `iam:CreateRole` with the boundary condition above; candidate role-scoped `iam:GetRole`, `iam:PutRolePolicy`, `iam:GetRolePolicy`, `iam:DeleteRolePolicy`, `iam:UpdateAssumeRolePolicy`, `iam:DeleteRole`. | Confirm tagging, policy lifecycle and other provider calls, trust constraints and prevention of changes to boundary policy and versions. |

**Account inventory and containment, 2026-12-02.** Following the owner's authorization for
agent-run read-only commands, STS identified the approved non-root `devAdmin` user in account
`373130539423`. The expected `hnb659fds` deploy, file-publishing, image-publishing and lookup IAM
role names each returned `NoSuchEntity`; this is not an inventory of differently named resources.
CloudFront returned one deployed distribution (`E3UL1JZPAVAYZ0`), one existing origin access
control (`E3MXXDOQIRABBK`), and no functions. These are global account resources; preserve them
and do not infer ownership or absence of other AWS resources from this limited inventory.

The existing distribution and OAC make broad initial lifecycle permissions a concrete risk. AWS's
[CloudFront authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudfront.html)
lists resource-tag conditions for distribution lifecycle actions, but no resource-tag condition for
OAC lifecycle actions. A candidate distribution tag boundary still requires review of creation,
tagging, tag mutation, service-provider calls and rollback; it does not solve OAC containment.
CloudFront supports request-tag conditions on distribution creation and resource-tag conditions on
distribution lifecycle operations. Its `TagResource` action can add tags to an existing
distribution; a role that can add the identifying tag to any distribution could potentially bring
an unrelated distribution within a tag-based lifecycle grant. Requiring an existing identifying
tag on tagging operations avoids that path but might prevent initial tagged creation, because the
new resource does not yet have the tag. Do not grant broad tagging or assume the creation-time
authorization context: prove the creation and tagging sequence and protection of the ownership tag
before treating tag conditions as containment. A synthetic IAM simulation illustrated the risk:
a candidate policy allowing `TagResource` by request tag and `UpdateDistribution` by matching
resource tag allowed both steps against the existing distribution ARN when supplied with the
corresponding hypothetical contexts. No tag or distribution was changed, and the simulation does
not establish the existing distribution's tags or actual principal permissions.

**Distribution creation review, 2026-12-03.** The imported OAC resolves the OAC identity for the
preview stack, but does not resolve distribution creation. The existing distribution
`E3UL1JZPAVAYZ0` must remain outside the preview execution role's update and delete authority.
AWS documents [import and drift detection support](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/resource-import-supported-resources.html)
for both `AWS::CloudFront::Distribution` and `AWS::CloudFront::Function`. A possible alternative
to a tag-based creation boundary is independent creation of the preview distribution, followed by
an exact-ID execution grant and CloudFormation import. This is an investigation candidate, not an
approved or proven deployment sequence. AWS's [tagged distribution creation API](https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_CreateDistributionWithTags.html)
requires both `CreateDistribution` and `TagResource`; a request-tag condition alone does not prove
that the latter cannot tag an existing distribution.

The present stack creates its bucket, function, distribution, bucket policy and publisher together.
An import cannot simply be substituted for its initial deployment: the distribution needs its
origin and routing function, the bucket policy refers to the assigned distribution ID, and the
publisher also refers to that ID. Review the exact import identifier and handler permissions,
dependency order, temporary origin access, import-only template restrictions, retention and rollback
before choosing stack boundaries or changing code. Independently created resources may incur charges
and remain after a failed import. Confirm the actual function name and permission scope, and prevent
accidental association with an existing distribution. Check whether a bootstrapless, staged stack or
the current bootstrap path is appropriate only after those dependencies are resolved; neither is
authorized here. A distribution replacement needs the same containment review for its new ID.

The publisher boundary remains deny-all until the actual bucket and distribution are independently
verified. Review the human publisher separately from GitHub OIDC, including all effective identity,
resource and organization policies, and test denial against the existing distribution. The OIDC
provider, environment enforcement and protected workflow path are still deployment gates. This
review adds no IAM grants and does not establish effective permissions or authorize AWS changes.

**Candidate staged hosting sequence, 2026-12-03.** Local synthesis into an isolated temporary
assembly showed `PreviewOrigin4173ED6B`, `PreviewOriginPolicy9A218AD9`, `Router16807C72`,
`PreviewDistributionF5EEDAB8`, `PublisherF0355618` and `PublisherDefaultPolicy113227AA`.
The bucket is retained on deletion and replacement. The function is named
`ca-central-1AuctionProBidderPreviewRouter932A6011` in this synthesis and has `AutoPublish: true`;
the distribution references its ARN, the bucket regional domain and the supplied OAC ID. The
bucket policy and publisher policy refer to the distribution ID. The distribution has no
`DeletionPolicy`, which [manual import requires](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-manually.html).
The template also has CDK metadata, bootstrap parameters and outputs. These observations are tied
to this synthesis; do not assume the logical IDs or generated function name survive code changes.

One candidate for further review keeps ownership in one hosting stack and uses separate changes:

1. Prepare a baseline template containing the retained private bucket, its TLS-deny policy, and
   the router. The bucket stays empty, public access remains blocked, and publishing stays disabled.
   Create the function under a reviewed exact name and verify its code, configuration and LIVE
   version; [CloudFront requires LIVE](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cloudfront-function.html)
   for distribution association. Review the bucket and function lifecycle permissions, fixed-name
   collision handling, baseline stack service role and cleanup before any creation.
2. Independently create the distribution using the verified bucket domain, LIVE function ARN,
   imported OAC ID and reviewed configuration. A separate short-lived creator would need
   account-wide creation authority; it can create other distributions while active. Restrict the
   principal, session and duration, review billable exposure, and independently read back the exact
   ID and configuration. A failed or uncertain response requires inventory and investigation, not
   a blind retry. No bucket grant or objects are needed to create the distribution; the precise
   deployed behavior must be verified. Do not infer private origin protection from an empty bucket.
3. An independent administrator grants the stack service role reviewed lifecycle access to that
   exact distribution ID, with denial checks for the existing distribution. After checking global
   ownership across enabled Regions, prepare an import change set adding only the matching
   distribution with an explicit, reviewed `DeletionPolicy`. Preserve existing resource properties
   and outputs; introduce no other resource or property change. Obtain the import identifier from
   the actual template summary and check provider permissions, tag behavior and configuration.
   Inspect the change set before execution. Import failure or uncertain ownership is a stop for
   investigation; it does not authorize deleting or recreating the distribution. Compare the actual
   configuration and run drift detection before a further stack update.
4. In a separate reviewed update, add the exact distribution-scoped CloudFront read grant to the
   bucket policy and add the bounded publisher role and policy. The OIDC provider, role trust,
   environment enforcement and human publisher path need independent review. Keep the publisher
   boundary explicitly deny-all until exact targets and effective access have been verified. Publish
   only after the full delivery and operator verification gate is met.

This is an untested dependency map, not a runbook or permission grant. The baseline must be
representable without inadvertently adding outputs or metadata during import, and its stack service
role and template must be protected from unauthorized updates throughout. Compare actual service
handler schema and IAM conditions, including `CreateDistribution`, tagged creation, reads, rollback,
function lifecycle and deletion. Confirm whether the current CDK application can produce each
stage without a logical-ID change; otherwise design a controlled seam before implementation. The
single-stack sequence still requires a scoped deployer or bootstrap alternative and does not establish
the security of the existing default bootstrap. Review retention, costs and cleanup for every partial
state, and repeat the sequence for replacements. No AWS resources or roles were changed in this review.

**Local import-template experiment.** A temporary, non-deployable projection of the synthesized
template retained only the bucket, its TLS-deny statement and the router as the baseline. An
intermediate template added the existing distribution definition with `DeletionPolicy: Retain` and
its OAC parameter. A local structural comparison confirmed that the three baseline resource
definitions were unchanged and that the distribution was the sole added resource; both projected
templates omitted outputs. This establishes only that the current synthesized JSON can be shaped
that way, not that CDK can generate the stages safely or that CloudFormation will accept them.
In particular, the intermediate adds a parameter, and its acceptance during import is unverified.
It also does not account for stack tags, actual properties or provider behavior. The projections
were written only to a temporary directory and are not deployment artifacts.

The production seam must generate and compare whole templates, not just resource counts: preserve
the baseline's parameters, metadata, rules, outputs, resource properties, logical IDs and stack
settings as required by the actual import operation. It must also preserve the exact TLS-deny
statement when the CloudFront allow is added later. Decide how to expose the OAC parameter in the
baseline before import, and whether a stable bootstrapless synthesis is appropriate, before making
any CDK change. The previously observed output rejection makes a real change-set inspection essential.
The candidate `Retain` prevents automatic distribution deletion on stack removal; any eventual
cleanup or replacement needs its own explicitly reviewed process and must account for continued
charges. It does not itself limit IAM permissions.

The prior regional schema review recorded that distribution and function handlers have additional
tagging and lifecycle declarations, but did not retain a full per-handler inventory in this document.
Do not treat the initial action table as a verified minimum or infer that all declared actions are
required. A fresh read of the regional type schemas, the chosen templates and the CloudFront
authorization reference is needed to build and validate a candidate policy. The account's existing
distribution must be excluded from mutation and tagging grants. No deployed AWS read or write was
performed for this experiment.

**Local CDK staging seam.** `FrontendStack` now accepts local-only `baseline` and `import` modes.
Both use a bootstrapless synthesizer and omit outputs; the baseline contains the same OAC parameter
as the import stage, although it is unused and CDK warns about it. In the import stage, a read-only
bucket reference prevents the origin construct from adding its CloudFront bucket-policy grant;
the new distribution has retain policies. A synthesized-template test compares the complete
baseline and import templates after removing the distribution and confirms that the bucket policy
contains only the TLS deny. A second test compares the distribution properties with the regular
full-stack synthesis. The first test failed before implementation because the distribution had no
retain policy; both tests now pass. The default full-stack template was also compared structurally
with the synthesis captured before this change and matched.

These checks do not establish CloudFormation acceptance or deployed permissions. The OAC parameter
warning, service-role and stack settings, import mapping, tags, actual live configuration and the
later update from bootstrapless stages to the regular full template all need review. In particular,
the full template has a different synthesizer, outputs, publisher, bucket grant and distribution
retention settings; do not deploy it as the next update without an explicit change-set review and
retention decision. The stages are not exposed by the deployment app and do not authorize any AWS
operation.

The local staging seam now also has a `ready` mode for examining the update after import. It uses
the same bootstrapless synthesizer and preserves the imported distribution, including retention on
deletion and replacement, while adding the distribution-scoped bucket grant and bounded publisher.
A synthesized-template test first failed because this stage did not preserve the retention
attributes; it now confirms the unchanged distribution, function and bucket, the TLS deny, the
distribution-specific CloudFront grant and the publisher boundary. All 18 infrastructure tests and
the infrastructure type-check passed. This stage still requires a separate change-set and effective
permission review: the GitHub OIDC provider, boundary policy, service role, stack settings and
human publisher are not established by the template. The import and ready templates have not been
deployed; preserving a distribution on deletion can also preserve charges until deliberate cleanup.

For the next user-operated, read-only review, after confirming the approved `devAdmin` identity in
account `373130539423`, retrieve only identifiers and handler permission declarations for the two
regional resource types. These queries inspect the public resource-type schemas and do not create or
modify resources. They do not establish effective permissions, actual calls or least privilege:

```sh
aws sts get-caller-identity --profile devAdmin --region ca-central-1 --output json --no-cli-pager
aws cloudformation describe-type --type RESOURCE --type-name AWS::CloudFront::Distribution --profile devAdmin --region ca-central-1 --query Schema --output text --no-cli-pager | python3 -c 'import json, sys; s = json.load(sys.stdin); print(json.dumps({"typeName": s.get("typeName"), "primaryIdentifier": s.get("primaryIdentifier"), "handlers": {k: v.get("permissions") for k, v in s.get("handlers", {}).items()}}, indent=2))'
aws cloudformation describe-type --type RESOURCE --type-name AWS::CloudFront::Function --profile devAdmin --region ca-central-1 --query Schema --output text --no-cli-pager | python3 -c 'import json, sys; s = json.load(sys.stdin); print(json.dumps({"typeName": s.get("typeName"), "primaryIdentifier": s.get("primaryIdentifier"), "handlers": {k: v.get("permissions") for k, v in s.get("handlers", {}).items()}}, indent=2))'
```

Compare the identity with the approved account and non-root user before running the schema reads.
If a read fails or returns no handler information, retain the exact safe error and stop policy
construction; do not broaden access or interpret an empty result as no permissions required.

**Owner-operated schema results.** The identity check returned the approved account and non-root
`devAdmin` user. The `ca-central-1` type schemas reported distribution primary identifier `Id` and
function primary identifier `FunctionARN`. The distribution read handler declares
`GetDistribution`, `GetDistributionConfig` and `ListTagsForResource`; its create and update
handlers also list connection-group and VPC-origin operations, distribution operations and tagging.
The delete handler lists `DeleteDistribution` and the two distribution reads. The function read
handler declares `DescribeFunction`, `GetFunction` and `ListTagsForResource`; create and update
also declare function publishing and tagging, while delete declares `DeleteFunction` and
`DescribeFunction`. The list handlers declare `ListDistributions` and `ListFunctions` respectively.
These are provider declarations, not evidence that every optional call is made for this template,
or that import uses only the read handler. The current preview has neither a VPC origin nor a
connection-group configuration; investigate an observed request before granting those actions.

The schema lists `cloudfront:CreateDistributionWithTags` as a create-handler permission. AWS's
[CloudFront authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudfront.html)
maps that API operation to IAM actions including `cloudfront:CreateDistribution` and
`cloudfront:TagResource`; do not assume the operation name is itself an independently valid IAM
action. Confirm any optional dependent action against the actual request and validate the policy.
The reference supports resource-specific distribution and function reads, including tag reads;
it lists creation without a resource ARN. The name observed in local synthesis can identify a
candidate function ARN, but must be verified against the exact final template and account.

For review only, a potential import-stage read fragment, after independent identity and ownership
checks, would grant the distribution read handler's three actions on
`arn:aws:cloudfront::373130539423:distribution/PREVIEW_ID`, and the function read handler's three
actions on `arn:aws:cloudfront::373130539423:function/VERIFIED_FUNCTION_NAME`. The placeholders
are not usable policy values. Keep the existing distribution outside those statements. Neither
fragment grants update, tagging, deletion, creation or stack operations; determine separately
whether and when those are required. Test intended access and denied access to existing resources,
including effective permissions from other policies, before relying on this design. No role or
policy was changed by these schema reads.

**Stage-by-stage permission review.** This table is a review inventory, not an attachable policy.
Scope every supported resource action to the independently verified preview ARN, and review the
actual provider calls and effective policies before using any grant. IAM allows are cumulative; the
absence of a grant here does not override another policy.

| Stage | Candidate responsibility | Containment and unresolved checks |
| --- | --- | --- |
| Baseline stack | Create the fixed-name bucket, set its public-access block and TLS-deny policy, and create and publish the router. Bucket operations target `arn:aws:s3:::auctionpro-bidder-preview-373130539423-ca-central-1`; function read, publish, update, tagging and delete actions, if needed, target the verified function ARN. | CloudFront `CreateFunction` does not support a resource ARN and can create other functions while allowed. A fixed expected name constrains subsequent actions, not creation itself. Review a time-limited creation grant, collision and uncertain-response recovery, tag behavior and baseline rollback. The retained bucket can survive failure; inspect ownership and state before retry. |
| Independent distribution creation | A separately controlled creator requests the reviewed distribution using the baseline origin, LIVE function and imported OAC. | `CreateDistribution` is account-wide where granted, and creation can incur charges. Review its session, expiry, request and failure recovery. Do not give wildcard update, tagging or delete on existing distributions. Independently record and verify the new ID and configuration. |
| Distribution import | The hosting stack service role reads the exact verified distribution and router, with any additional import-handler access justified separately. The operator is limited to the reviewed stack, import change set and service role. | Confirm `Id` against the actual template summary, compare configuration, check cross-Region ownership and inspect the change set. The provider's declared read actions do not prove the complete import permission set. Preserve the existing distribution and OAC. |
| Ready update | Update the exact bucket policy to add the intended distribution's read grant; create the preview publisher role with the separately administered deny-all boundary and add its scoped inline policy. | Review the precise generated role name, creation and rollback actions, OIDC provider and trust. The boundary limits permissions but does not limit who can assume the role. Keep boundary administration separate and test effective denials before enabling publishing. |
| Later operation and recovery | Give a human publisher and any eventual GitHub publisher only reviewed object and exact-distribution invalidation access. Handle infrastructure updates, retained resources and recovery through separately controlled operators. | A publisher's cooperative lock cannot stop a direct writer. Verify resource policies and all other effective grants; preserve the known-good artifact. Replacements introduce new IDs and require a new review. |

The baseline's bucket-scoped `s3:PutBucketPublicAccessBlock` is a permissions-management action,
and AWS maps both setting and deleting the bucket's public-access block to it. Likewise,
`s3:PutBucketPolicy` can replace the entire policy, not merely append the desired statement. Exact
bucket scoping therefore does not by itself enforce the four block settings, TLS deny or intended
CloudFront principal. Protect the stack template, service role and who can operate the stack;
inspect each change set and verify the resulting public-access block and policy. Do not assume a
permissions boundary or simulation can inspect the contents of an arbitrary replacement policy.
See the [S3 authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_s3.html)
and [CloudFormation service-role behavior](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html).
Investigate whether the provider actually requires the public-access-block mutation for the
baseline and rollback; AWS states that enabling all four settings when creating a general-purpose
bucket requires only `CreateBucket`, but CloudFormation may use separate calls. Do not remove a
needed control or grant unverified permissions merely to make creation succeed.

The same service role may be used for later stack operations by principals allowed to operate the
stack, even without a fresh `iam:PassRole` check. Separate time-bounded grants and independent
approval of each change-set execution are candidate operational controls, not automatic safeguards.
Review rollback while permissions are active, expiry during long-running operations, access to role
policy versions, and the consequences of a failed or partially completed stage. No deployed IAM
policy has been created or validated from this inventory.
The OAC ID is assigned on creation. Before approving an execution policy, demonstrate how creation,
reads, updates, rollback and replacement remain confined to the preview OAC without granting
access to the existing OAC or unrelated resources. A staged, independently administered exact-ID
policy is a review option, not a verified CloudFormation deployment protocol. Do not proceed by
granting wildcard OAC update or delete just to make deployment succeed. Recheck inventory and
effective denial cases immediately before any eventual resource-changing action.

**Staged OAC import candidate - local design review.** AWS lists `AWS::CloudFront::OriginAccessControl`
as supporting [resource import and drift detection](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/resource-import-supported-resources.html).
A possible way to know the ID before granting lifecycle access is:

1. Independently administer a time-limited creator grant for `cloudfront:CreateOriginAccessControl`
   on `*`; do not grant that identity broad OAC update or delete. Review the exact OAC config,
   intended owner and unique preview name, and preserve the existing account inventory. Create
   only after a separate resource-change decision; capture the ID and verify its full configuration.
   If the response is uncertain, stop and reconcile the observed resources before any retry.
2. Independently administer the execution policy with OAC reads and needed lifecycle permissions
   scoped to that exact new ID. Explicitly verify denial for the existing OAC and review all other
   effective grants. The ID is not an authorization claim from the browser or application.
3. Import the identified OAC into a small, separately managed CloudFormation stack whose template
   matches the actual configuration and specifies a deletion policy. AWS says an import change set
   cannot simultaneously create, delete or change resource properties; verify the import identifier,
   change set, provider permissions, and drift before relying on the result. Pass the verified ID to
   the preview distribution. The local preview stack now accepts this ID and synthesis assertions
   check that it uses the parameter without creating another OAC. The separately managed OAC stack
   has a locally tested definition with retained deletion behavior. The creation and import
   procedure has not been implemented or verified.
4. For replacement, repeat creation and exact-ID policy review for the new OAC, keep both IDs
   permitted only as necessary through the reviewed switch and rollback window, then retire the old
   preview OAC deliberately after checking references and preserving evidence. Retention and cleanup
   are explicit operator decisions. Never reuse or delete the pre-existing account OAC.

For initial creation in the approved account, the intended CloudFront request body is:

```json
{
  "Name": "auctionpro-bidder-preview-373130539423-ca-central-1",
  "OriginAccessControlOriginType": "s3",
  "SigningBehavior": "always",
  "SigningProtocol": "sigv4"
}
```

The returned ID must be checked against the response and an independently read configuration
before preparing the exact-ID execution policy and import. A 409 `OriginAccessControlAlreadyExists`
is a stop for investigation, not proof of ownership. The current CDK template fixes this name, so
the replacement step above is only a direction: prepare and test a distinct replacement name and
matching import template before attempting parallel replacement. Do not assume two OACs with the
same name and settings can coexist. An interrupted or failed import preserves the OAC under its
own lifecycle; inspect the actual CloudFormation state and OAC before any retry or cleanup.

The approved account's regional CloudFormation type schema reports `/properties/Id` as the OAC
primary identifier. Its declared read handler uses `cloudfront:GetOriginAccessControl`; its update
handler adds `cloudfront:UpdateOriginAccessControl`, and its delete handler adds
`cloudfront:DeleteOriginAccessControl`. These declarations inform the exact-ID policy; they do not
prove the permissions used by an import or effective denial in this account. Read-only schema
inspection also found that the other resource handlers declare tagging and additional lifecycle
actions beyond the initial candidate table. These broad handler declarations cover optional
resource properties and are not a minimum policy; review the synthesized configuration and actual
calls instead of granting the entire lists. In particular, the IAM role update handler declares
boundary removal, which must not be granted to the execution role.

For the locally synthesized OAC template, read-only `cloudformation get-template-summary` in
`ca-central-1` returned one resource type, logical ID `OriginAccessControl`, import identifier `Id`
and no parameters. `validate-template` also returned no parameters or IAM capabilities. These
checks did not create a change set or stack and do not establish resource configuration, import
success or effective permissions.

Read-only IAM inspection found `devAdmin` in the `Administrators` group, which has the AWS-managed
`AdministratorAccess` policy attached. The user has no directly attached or inline policies, and
the group has no inline policies. Other controls can still affect effective access; this inventory
does not prove effective administrator permission. In particular, adding the candidate scoped
allow directly to `devAdmin` would not restrict the group's existing allow. A separately scoped
role, with independently reviewed trust, policies, boundary and session handling, is needed to
exercise the proposed creator permissions. Administration of that role and its policy must remain
distinct from the role's short-lived publishing or creation session.

**Creator session handling.** AWS documents that a standard CLI role profile caches temporary
credentials on disk. Current AWS CLI documentation describes `credential_cache = memory`, but
it applies only to the CLI's assume-role providers; CLI history or debug output can still persist
or print STS responses. The locally installed CLI reports `2.35.8`. AWS's `2.42.0` changelog
includes the memory-cache feature, which is absent from the older `2.35.8` changelog. Do not rely
on that setting in the installed version or use a default role profile under the repository's
no-secret-persistence rule. AWS CLI `2.42.0` was downloaded to `/tmp` and its package signature
verified against the fingerprint published in AWS's installation documentation; the temporary
binary reports `2.42.0`. The system installation and AWS configuration were not changed. No role
session was created in AWS. A local loopback STS double using only synthetic credentials exercised
the temporary CLI's `credential_cache = memory` setting with CLI history disabled. The initial
trace showed write-mode opens of the user's existing `~/.aws/cli/cache/session.db` telemetry
database. AWS CLI 2.42.0 source identifies this as session-ID telemetry; its source setting
`AWS_CLI_SESSION_ID_DISABLED=true` avoids opening that database. A repeat with the setting enabled
completed the synthetic role request with no traced write attempts under the CLI cache path. A
separate synthetic static-credential `source_profile` test with the same safeguards also completed
without traced cache-path writes.
No real role credentials were used; no existing cache was inspected, deleted or restored. This is
a narrow local result for those synthetic profiles, not proof for the
actual `devAdmin` source profile, all caches, CLI history, other tools or deployed role sessions.
Review those separately and avoid debug output before testing a real creator. This is not evidence
that a scoped role exists.

**Import review inputs.** For the synthesized `AuctionProBidderPreviewOac` template, the OAC
logical ID is `OriginAccessControl`. The preview OAC was independently identified as
`EW61BKQ768Z18`; the proposed mapping is below. It must never be replaced with the existing
account OAC's ID:

```json
[
  {
    "ResourceType": "AWS::CloudFront::OriginAccessControl",
    "LogicalResourceId": "OriginAccessControl",
    "ResourceIdentifier": { "Id": "EW61BKQ768Z18" }
  }
]
```

The smallest candidate OAC-specific identity-policy grant for initial import is a read on that
exact ID. This is one statement in a separately reviewed service-role policy, not a complete
CloudFormation, deployer or bootstrap policy:

```json
{
  "Effect": "Allow",
  "Action": "cloudfront:GetOriginAccessControl",
  "Resource": "arn:aws:cloudfront::373130539423:origin-access-control/EW61BKQ768Z18"
}
```

Keep OAC update and delete outside the initial candidate until needed and reviewed. The resulting
role's other policies, boundary, trust and organization controls still determine effective access;
the statement alone cannot establish isolation. A synthetic identity policy containing this
statement with a fictitious ID returned no IAM Access Analyzer validation findings. An IAM custom
policy simulation initially appeared inconclusive because the query omitted the nested per-resource
results. A corrected query showed `GetOriginAccessControl` allowed for the fictitious preview ID
and implicitly denied for the existing OAC; update and delete were implicitly denied for both.
This evaluates only the supplied synthetic policy, not the effective permissions of an actual
service role or a deployed import. Neither call created or modified an AWS resource.

On 2026-12-03 UTC, Access Analyzer returned no findings for the candidate with the actual preview
ID. Custom-policy simulation allowed its read, implicitly denied the existing OAC's read, and
implicitly denied update and delete for both IDs. This evaluates the supplied policy only; it is
not a service role, an effective permission test, or proof of the permissions CloudFormation needs.
Local OAC synthesis produced one retained OAC with S3, always signing and SigV4 properties; its
account-dependent name resolves to the independently read preview name in the approved account.
The initially synthesized template included an ID output; the import attempt below demonstrated
that the output must be omitted. Compare the exact template and actual configuration before import.

AWS lists this resource type as supporting both import and drift detection. AWS's documented drift
prerequisites include resource read, `cloudformation:DetectStackDrift`,
`cloudformation:DetectStackResourceDrift` and `cloudformation:BatchDescribeTypeConfigurations`;
these are not included in the candidate import grant above and their effective use remains to be
reviewed. See [resource type support](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/resource-import-supported-resources.html)
and [drift detection permissions](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-stack-drift.html).

Before an import change set, synthesize the OAC app separately and review the exact template,
including its retained resource and absence of outputs. The local OAC app uses CDK's bootstrapless synthesizer,
supports no assets and no longer includes the bootstrap-version parameter; this does not configure
or authorize a service role. The main preview stack still needs its separately reviewed bootstrap.
Verify the target stack,
service role and reviewed template match the new control's actual configuration and ID. An import
change set for a new stack itself creates an empty CloudFormation stack, even before execution;
creating it requires the separate resource-change decision. Inspect the change set for exactly the
intended import and no unrelated changes. On failure or an uncertain response, inspect stack,
change-set and OAC state, preserve evidence, and reconcile ownership before retrying; do not delete,
adopt another OAC, or broaden permissions automatically. After import, check drift before handing
the verified ID to the preview stack. This is a review sequence, not a verified runbook.

CloudFormation explicitly says it does not check that the template's property values match an
imported resource. Independently compare the exact OAC configuration before import and run drift
detection after `IMPORT_COMPLETE`; the import result alone is not that comparison. Preserve the
template, mapping, change-set review, resource ID and safe operation events for evidence.

| State | Candidate recovery decision |
| --- | --- |
| Create response lost or 409 returned | Stop; compare the pre-change inventory, current OAC list, configuration and available audit evidence. Establish which ID was actually created and owned before any import, retry or cleanup. |
| Import change set created but not executed | Inspect the stack, change set, exact ID and role; do not treat a pending change set as an imported resource. The newly created empty stack itself needs deliberate handling. |
| `IMPORT_IN_PROGRESS` or `IMPORT_ROLLBACK_IN_PROGRESS` | Wait for a terminal state and inspect events; do not concurrently modify or delete resources. |
| `IMPORT_ROLLBACK_FAILED` or unclear ownership | Stop and review actual stack resource state, change-set status, events and OAC configuration before a targeted recovery; do not assume rollback deleted or detached the OAC. |
| `IMPORT_COMPLETE` with matching configuration and drift review | Record the stack and exact ID, then review access and the main preview deployment separately. |
| Teardown or revert after import | Preserve evidence; review distribution associations first. The template retains the OAC when removed from the stack, so it remains outside CloudFormation management and requires a separate decision. CloudFront requires all associations removed before a deliberate OAC delete, which uses the current ETag. Never remove the existing account OAC. |

These are decision points, not tested recovery commands. See AWS on
[import states and configuration](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-manually.html),
[reverting imports](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/resource-import-revert.html),
and [OAC deletion](https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_DeleteOriginAccessControl.html).

**Import-deployer policy fragments.** The following synthetic-account candidate demonstrates
containment for a dedicated OAC import operator. The role name is a proposed name, not an existing
role. It is an incomplete identity policy or permissions-boundary fragment: it omits inspection,
recovery and other operations. The `CreateChangeSet` condition requires the explicit intended role;
the separate execute statement is limited to the OAC stack because AWS does not list `RoleArn` as
an `ExecuteChangeSet` condition key. Execution must follow inspection of the actual change set,
its creator, stack and associated service role; restrict who can create or execute change sets on
that stack. Never grant these fragments on top of unrestricted CloudFormation access and assume
they constrain it.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "cloudformation:CreateChangeSet",
      "Resource": "arn:aws:cloudformation:ca-central-1:373130539423:stack/AuctionProBidderPreviewOac/*",
      "Condition": {
        "ArnEquals": { "cloudformation:RoleArn": "arn:aws:iam::373130539423:role/auctionpro/bidder-preview/oac-execution" },
        "ForAllValues:StringEquals": { "cloudformation:ImportResourceTypes": "AWS::CloudFront::OriginAccessControl" },
        "Null": { "cloudformation:ImportResourceTypes": "false" },
        "StringEquals": { "cloudformation:ChangeSetName": "preview-oac-import-20261203" }
      }
    },
    {
      "Effect": "Allow",
      "Action": "cloudformation:ExecuteChangeSet",
      "Resource": "arn:aws:cloudformation:ca-central-1:373130539423:stack/AuctionProBidderPreviewOac/*",
      "Condition": { "StringEquals": { "cloudformation:ChangeSetName": "preview-oac-import-20261203" } }
    },
    {
      "Effect": "Allow",
      "Action": "iam:PassRole",
      "Resource": "arn:aws:iam::373130539423:role/auctionpro/bidder-preview/oac-execution",
      "Condition": { "StringEquals": { "iam:PassedToService": "cloudformation.amazonaws.com" } }
    }
  ]
}
```

The import-type condition limits the allowed type list and requires that context to be present;
the `Null` check avoids the empty-set behavior of `ForAllValues`. It does not identify the particular
OAC: the exact-ID service-role policy and change-set review remain necessary. IAM Access Analyzer
returned no validation findings on the synthetic fragments. Custom policy simulations allowed the
OAC-only import context and denied an unrelated type, a mixed list and absent import-type context.
Earlier simulations allowed create and execute for the intended stack and denied both for an
unrelated stack; a different role context denied create. A PassRole simulation allowed the named
role for CloudFormation, denied an unrelated role, and denied both for EC2 or absent service
context. These were synthetic policy and context inputs, not service requests. Rollback, change-set
ownership, other grants, boundaries and actual CloudFormation calls remain unverified. Review
effective role policies and live denial behavior before depending on them.

The candidate now additionally limits creation and execution to the named change set
`preview-oac-import-20261203`. Access Analyzer returned no findings for this revised fragment;
custom-policy simulation with supplied context allowed the named create and execute, denied a
different name for both, denied execute with no name, and denied execute on another stack. This
does not prove that actual CloudFormation requests supply these context values or that the
change-set contents are safe. A name can be reused after deletion; control who can create change
sets, and inspect the actual change-set ID, creation time, template, role, mapping and changes
before execution. The fragment omits read operations and is not a complete operator policy.

**Proposed service and operator permission inventory.** The service role candidate is a new
`/auctionpro/bidder-preview/oac-execution` role trusted by `cloudformation.amazonaws.com`, with
the exact-ID `GetOriginAccessControl` grant above and no OAC create, update or delete grant. No
other identity or resource grant has been reviewed for it. The minimum actual import permissions
remain unproven. The operator candidate is a separately assumed role trusted by the approved
`devAdmin` user, not the administrator's existing session. Its import mutations are the fragment
above; its inspection permissions need `DescribeChangeSet`, `DescribeStacks`, `DescribeStackEvents`,
`DescribeStackResource`, `ListStackResources` and `GetTemplate` on the named stack, plus
`GetOriginAccessControl` on the preview ID. A later drift reviewer needs the separately reviewed
drift actions and exact-ID read described above. AWS lists some drift-status and type-configuration
reads without resource-level scoping; do not add wildcard permissions without reviewing the exact
operations. Neither candidate includes role administration, change-set deletion, stack deletion,
OAC lifecycle mutations or recovery. Organization controls, session policies, boundaries and
other identity policies affect effective access; verify the actual roles and sessions independently.

**Inspection and drift policy candidate.** This separate policy permits inspection and drift
checks but no change-set execution. The two wildcard statements concern read actions for which
the CloudFormation authorization reference lists no resource-level scope; they can expose the
corresponding account-wide status or type-configuration information. Grant them only to the
reviewer who needs them, and review the information exposure before attaching the policy.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "cloudformation:DescribeChangeSet", "cloudformation:DescribeStacks",
        "cloudformation:DescribeStackEvents", "cloudformation:DescribeStackResource",
        "cloudformation:ListStackResources", "cloudformation:GetTemplate",
        "cloudformation:DetectStackDrift", "cloudformation:DetectStackResourceDrift",
        "cloudformation:DescribeStackResourceDrifts"
      ],
      "Resource": "arn:aws:cloudformation:ca-central-1:373130539423:stack/AuctionProBidderPreviewOac/*"
    },
    {
      "Effect": "Allow",
      "Action": ["cloudformation:DescribeStackDriftDetectionStatus", "cloudformation:BatchDescribeTypeConfigurations"],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": "cloudfront:GetOriginAccessControl",
      "Resource": "arn:aws:cloudfront::373130539423:origin-access-control/EW61BKQ768Z18"
    }
  ]
}
```

On 2026-12-03 UTC Access Analyzer reported no findings for this candidate. Custom-policy
simulations allowed `DescribeChangeSet` and `DetectStackDrift` on the intended stack and denied
both on another stack; allowed the two wildcard-only reads and the preview OAC read; and denied
reading the existing OAC, updating the preview OAC and executing a change set. These simulations
do not establish real effective permissions or that the full drift workflow succeeds. CloudFormation
reports unsupported or unexamined properties separately; inspect resource-level results and do not
treat a stack-level success alone as proof of a matching OAC.

**Ownership evidence and limit.** The approved creator session created this OAC directly and its
ID was independently read back. A 2026-12-03 UTC `describe-stack-resources` lookup by that physical
ID in `ca-central-1` returned `ValidationError: Stack for EW61BKQ768Z18 does not exist`. This is
evidence of no association found by that lookup in the approved Region at that time, not a
cross-Region ownership proof. CloudFormation checks same-Region ownership during import; AWS says
global resources must also be checked for management in other Regions. A cross-Region check needs
the relevant account Regions identified and approved before deployed AWS commands target them.
Recheck immediately before import and reconcile any positive or incomplete result. See
[manual import validation](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-manually.html).

On 2026-12-03 UTC, `ec2 describe-regions --all-regions` through the approved `ca-central-1`
endpoint listed 19 enabled Regions, including `ca-central-1`; `af-south-1` and `ca-west-1` were
opted in and the other 17 did not require opt-in. This is a point-in-time list, not permission to
query the other Regions. Before a cross-Region check, obtain approval for the target Regions,
re-enumerate enabled Regions and verify the account and non-root identity. Query
`cloudformation describe-stack-resources --physical-resource-id EW61BKQ768Z18` in each approved
enabled Region. Record each Region's result, treat the specific `Stack for EW61BKQ768Z18 does not
exist` validation response as no stack found by that lookup, and stop on any returned association,
other error or Region not checked. The results are point-in-time evidence, not protection against
another actor importing the OAC afterward. Do not enable Regions or configure Resource Explorer
as part of this check.

The owner subsequently authorized agent-run lookups in the 18 other enabled Regions. On
2026-12-03 UTC, the agent reverified the `devAdmin` identity and that the enabled-Region list
matched the approved list, then queried the preview OAC's physical ID in each of those Regions.
All 18 returned the specific no-stack validation response; the earlier `ca-central-1` lookup did
the same. No association was found by these point-in-time lookups. They cannot rule out a later
import or changes after the checks, and do not establish effective import permissions. No AWS
resources were changed by these reads.

**Concrete command candidates.** These commands have not been run and are not authorization for
resource changes. They use the current reviewed IDs and names; recheck identity, names, ownership,
policies and template immediately before use. The operator policy and role/session setup must be
completed and reviewed first. `oac-execution` and `oac-import-operator` both returned `NoSuchEntity`
in read-only checks on 2026-12-03 UTC; names are not reserved. The service role can be created by
the approved IAM administrator with the following trust and its only proposed inline permission:

```sh
aws iam create-role --profile devAdmin --region ca-central-1 \
  --role-name oac-execution --path /auctionpro/bidder-preview/ \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"cloudformation.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
aws iam put-role-policy --profile devAdmin --region ca-central-1 \
  --role-name oac-execution --policy-name preview-oac-read \
  --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"cloudfront:GetOriginAccessControl","Resource":"arn:aws:cloudfront::373130539423:origin-access-control/EW61BKQ768Z18"}]}'
```

Stop if either operation has an uncertain outcome; inspect the role and its policy before retrying.
Read back trust, boundary, attached and inline policies and account/organization controls. Do not
assume that this grant is sufficient or that the role is exclusively usable by one stack.

After the separately reviewed operator role has been created and its memory-only assumed session
verified, the candidate change-set request is below. `auctionpro-oac-import-operator` is a local
profile name for that verified session, not an existing configured profile. The change-set request
creates an empty CloudFormation stack even before execution. Use a fresh, recorded client token;
the example token below is intended only for this request and must not be reused for a different one.
Synthesize and inspect the OAC template immediately beforehand; do not let the main stack's synth
overwrite `cdk.out` between review and this call.

```sh
AWS_CONFIG_FILE="$task_config" AWS_CLI_SESSION_ID_DISABLED=true AWS_PAGER='' AWS_MAX_ATTEMPTS=1 \
  /tmp/auctionpro-awscli-review/aws/dist/aws cloudformation create-change-set \
  --profile auctionpro-oac-import-operator --region ca-central-1 --no-cli-pager \
  --stack-name AuctionProBidderPreviewOac --change-set-name preview-oac-import-20261203 \
  --change-set-type IMPORT --role-arn arn:aws:iam::373130539423:role/auctionpro/bidder-preview/oac-execution \
  --client-token preview-oac-import-20261203-01 \
  --template-body file://cdk.out/AuctionProBidderPreviewOac.template.json \
  --resources-to-import '[{"ResourceType":"AWS::CloudFront::OriginAccessControl","LogicalResourceId":"OriginAccessControl","ResourceIdentifier":{"Id":"EW61BKQ768Z18"}}]'
```

Do not execute the change set merely because creation succeeds. Review the actual change-set ARN,
stack, service role, exact template and resource mapping, all changes and events; reconcile
uncertain responses before retrying. The actual service calls, complete operator policy, session
setup, cross-Region ownership and effective permissions remain unverified. No distribution or site
publication is included in this candidate.

**Change-set preflight evidence - 2026-12-03 UTC.** After role creation, local OAC synthesis
produced template SHA-256 `16b0a3b11443ae451a907800d08b29d5908d026f6aab9150b8047da0f99c5c75`.
Read-only checks verified the approved administrator identity, absent target stack, current
preview OAC configuration, single retained OAC template and account-resolved name. CloudFormation
template validation and summary succeeded and identified `OriginAccessControl` by `Id`. The
candidate command above now uses the isolated CLI and memory-cache configuration from the
verified session rather than the older system CLI. Recheck the template checksum, identity, role
policies, OAC and expiration immediately before creation. The operator policy's mutation grant
expires at `2026-12-03T05:44:44Z`; do not extend it automatically. A returned change set's
`PhysicalResourceId` is optional in AWS's API: compare it if present, preserve the submitted
mapping and stop for review if the actual target cannot be established before execution. No
change set or stack was created by this preflight.

**Change-set creation evidence - 2026-12-03 UTC.** The owner authorized creating and inspecting
the change set and empty stack. The first request was rejected with `ValidationError` because an
import cannot add `Outputs`; subsequent read-only checks found no stack or change set from that
request. A regression assertion on the existing synthesized-template seam failed with the old
output present. Removing the OAC stack output made all 15 infrastructure tests and type-check pass;
`npm run synth:frontend-oac`, CloudFormation `validate-template` and `get-template-summary` passed.
The corrected template SHA-256 is
`ea8da61920620ae2fdfcddfcfdee42f010c72d9496591f0639ac8b6a255978b5`. The OAC ID remains available
from the physical stack resource after import; no output is necessary for the manually supplied
preview parameter. This defect is locally verified and the corrected change-set creation was
accepted; the import itself is not verified.

The verified operator session submitted the corrected template and mapping with a new client token.
Change set `preview-oac-import-20261203` has ID
`arn:aws:cloudformation:ca-central-1:373130539423:changeSet/preview-oac-import-20261203/eae8c3b4-e081-4e26-b460-66013e011f24`,
status `CREATE_COMPLETE` and execution status `AVAILABLE`. It reports exactly one change: import
`AWS::CloudFront::OriginAccessControl`, logical ID `OriginAccessControl`, physical ID
`EW61BKQ768Z18`. The stack is `REVIEW_IN_PROGRESS`, contains no resources, and names the reviewed
`oac-execution` role. CloudFormation's stored original change-set template matches the corrected
local template. The change set has not been executed; drift has not been checked. The operator's
mutation grant still has the independently recorded expiry and must not be silently renewed.

**Import execution evidence - 2026-12-03 UTC.** The owner explicitly authorized execution and
inspection. Immediately beforehand, the agent verified the caller, the exact change-set ID and
single import action, `REVIEW_IN_PROGRESS` stack and empty resource list, service role, stored
template and corrected local template checksum, OAC configuration, both role trust and policies,
and unexpired operator grant. A traced isolated memory-cache session returned the expected operator
identity with no AWS-directory write attempts for that identity request. The operator executed the
reviewed change set once. CloudFormation reported `IMPORT_COMPLETE` and the stack contains exactly
`OriginAccessControl` with physical ID `EW61BKQ768Z18`. An independent OAC read matched the
reviewed name, S3 origin, always signing and SigV4; the previous account OAC remained in inventory.

During import, CloudFormation reported it would not apply stack-level tags because applying them
would cause a replacement; the resource ended in `UPDATE_COMPLETE` and the stack in
`IMPORT_COMPLETE`. No tags were requested on the stack. Drift status remains `NOT_CHECKED`: the
independent configuration comparison and import success do not replace drift detection. Review and
authorize the drift operation separately. No distribution or site was deployed by this import.

**Drift verification - 2026-12-03 UTC.** The owner authorized agent-run drift detection using
`devAdmin` in `ca-central-1`. After rechecking the caller, imported stack and its single OAC,
the agent started detection `d084ab00-eedb-11f1-b334-06ffcf8d41fb`. CloudFormation returned
`DETECTION_COMPLETE`, stack status `IN_SYNC` and zero drifted resources. The individual
`OriginAccessControl` resource `EW61BKQ768Z18` was `IN_SYNC`, with no property differences;
its reported actual and expected name, origin type, signing behavior and signing protocol match.
This verifies the imported OAC's checked properties at that time, not the main preview stack or
site deployment. No distribution or site was deployed.

**Combined operator policy and session candidate - 2026-12-03 UTC.** The following candidate
combines the scoped import mutation and inspection permissions for a role named
`/auctionpro/bidder-preview/oac-import-operator`, trusted only by the approved `devAdmin` user.
The timestamp is a synthetic test value, not an operational grant. At issuance, independently set
a short actual expiration on all three mutation statements and validate the resulting policy; the
inspection statements remain available after expiry. The expiry does not constrain other attached
policies, protect against an administrator changing the role, or undo an operation already started.
An expired or uncertain operation needs inspection and a fresh decision rather than automatic renewal.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "CreateReviewedImport",
      "Effect": "Allow",
      "Action": "cloudformation:CreateChangeSet",
      "Resource": "arn:aws:cloudformation:ca-central-1:373130539423:stack/AuctionProBidderPreviewOac/*",
      "Condition": {
        "ArnEquals": {
          "cloudformation:RoleArn": "arn:aws:iam::373130539423:role/auctionpro/bidder-preview/oac-execution"
        },
        "ForAllValues:StringEquals": {
          "cloudformation:ImportResourceTypes": "AWS::CloudFront::OriginAccessControl"
        },
        "Null": {
          "cloudformation:ImportResourceTypes": "false"
        },
        "StringEquals": {
          "cloudformation:ChangeSetName": "preview-oac-import-20261203"
        },
        "DateLessThan": {
          "aws:CurrentTime": "2030-01-01T00:00:00Z"
        }
      }
    },
    {
      "Sid": "ExecuteReviewedImport",
      "Effect": "Allow",
      "Action": "cloudformation:ExecuteChangeSet",
      "Resource": "arn:aws:cloudformation:ca-central-1:373130539423:stack/AuctionProBidderPreviewOac/*",
      "Condition": {
        "StringEquals": {
          "cloudformation:ChangeSetName": "preview-oac-import-20261203"
        },
        "DateLessThan": {
          "aws:CurrentTime": "2030-01-01T00:00:00Z"
        }
      }
    },
    {
      "Sid": "PassExecutionRole",
      "Effect": "Allow",
      "Action": "iam:PassRole",
      "Resource": "arn:aws:iam::373130539423:role/auctionpro/bidder-preview/oac-execution",
      "Condition": {
        "StringEquals": {
          "iam:PassedToService": "cloudformation.amazonaws.com"
        },
        "DateLessThan": {
          "aws:CurrentTime": "2030-01-01T00:00:00Z"
        }
      }
    },
    {
      "Sid": "InspectStack",
      "Effect": "Allow",
      "Action": [
        "cloudformation:DescribeChangeSet",
        "cloudformation:DescribeStacks",
        "cloudformation:DescribeStackEvents",
        "cloudformation:DescribeStackResource",
        "cloudformation:ListStackResources",
        "cloudformation:GetTemplate"
      ],
      "Resource": "arn:aws:cloudformation:ca-central-1:373130539423:stack/AuctionProBidderPreviewOac/*"
    },
    {
      "Sid": "ReadPreviewOac",
      "Effect": "Allow",
      "Action": "cloudfront:GetOriginAccessControl",
      "Resource": "arn:aws:cloudfront::373130539423:origin-access-control/EW61BKQ768Z18"
    }
  ]
}
```

Access Analyzer returned no findings for this exact synthetic-timestamp policy. IAM custom-policy
simulations allowed intended create, execute and PassRole before expiry and denied them at expiry;
they denied create on another stack, execute with another name, read of the existing OAC, and
update of the preview OAC. Stack inspection was allowed. These supplied-context simulations do
not establish that the actual service request provides the condition keys or that this policy is
sufficient to complete import, and do not include organization, boundary or other effective grants.
The candidate excludes drift detection; use the separate drift-review candidate only after review.

Use the same isolated AWS CLI 2.42.0 approach exercised for the creator: a temporary non-secret
config with `source_profile = devAdmin`, `role_arn` naming the operator, `credential_cache = memory`,
`duration_seconds = 900`, history disabled, and `AWS_CLI_SESSION_ID_DISABLED=true`. Verify the
source identity, exact role trust and all attached/inline policies before assuming it, then verify the
assumed-role ARN before any change-set call. The creator role session test showed no AWS-directory
write attempts during the traced identity request; it does not prove all possible persistence paths
or the operator session itself. Never print STS credentials or use debug output; stop on unexpected
credential source, write attempt, identity, policy, response or session behavior. The temporary
profile does not itself constrain other policies or the administrator identity.

**Operator issuance and session preparation.** The reviewed policy template lives at
[`infrastructure/frontend/bidder-web/oac-import-operator-policy.json`](../../infrastructure/frontend/bidder-web/oac-import-operator-policy.json).
Its three expiry values are intentionally invalid placeholders. Replacing them with the synthetic
`2030-01-01T00:00:00Z` produces the policy validated and simulated above. For an actual issuance,
the following local preparation chooses a 30-minute UTC window and writes only non-secret policy
data to a private temporary file. This is a candidate command sequence, not authorization to run
AWS commands. An approval must specify who performs the deployed operations; verify the account,
region and non-root administrator immediately before them.

```sh
task_expiry=$(date -u -d '+30 minutes' +%Y-%m-%dT%H:%M:%SZ)
export task_expiry
task_policy=$(mktemp /tmp/auctionpro-oac-operator-policy.XXXXXX)
export task_policy
python3 - <<'PY'
import json, os
from pathlib import Path
source = Path('infrastructure/frontend/bidder-web/oac-import-operator-policy.json').read_text()
assert source.count('REPLACE_WITH_UTC_EXPIRY') == 3
policy = source.replace('REPLACE_WITH_UTC_EXPIRY', os.environ['task_expiry'])
json.loads(policy)
Path(os.environ['task_policy']).write_text(policy)
PY
printf 'Operator mutation grant expires at %s\n' "$task_expiry"
```

Validate the materialized policy with IAM Access Analyzer, check the selected expiry has not passed,
and compare the statements with the reviewed template before issuance. The independently
administered service role must already have been created and inspected as described below. The
operator role's proposed issuance is:

```sh
aws iam create-role --profile devAdmin --region ca-central-1 \
  --role-name oac-import-operator --path /auctionpro/bidder-preview/ \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":"arn:aws:iam::373130539423:user/devAdmin"},"Action":"sts:AssumeRole"}]}'
aws iam put-role-policy --profile devAdmin --region ca-central-1 \
  --role-name oac-import-operator --policy-name preview-oac-import \
  --policy-document "file://$task_policy"
```

Stop after an uncertain result and inspect before retrying. Read back the role trust and path,
permissions boundary, attached and inline policy lists and full inline policy. Confirm the intended
expiry and no unexpected grants; inspect applicable organization and session controls. Delete only
the temporary policy file created by this procedure when it is no longer needed. The role remains
for deliberate review; expiry of its mutation grant is not role deletion.

For a verified local source profile and the previously signature-verified isolated AWS CLI 2.42.0,
prepare a temporary non-secret config. Do not use the installed older CLI for this role session.
Ensure conflicting AWS credential-provider environment variables and CLI history are disabled;
verify the isolated binary and source profile behavior again first.

```sh
task_config=$(mktemp /tmp/auctionpro-oac-operator-config.XXXXXX)
cat > "$task_config" <<'EOF'
[profile devAdmin]
region = ca-central-1
cli_history = disabled
[profile auctionpro-oac-import-operator]
role_arn = arn:aws:iam::373130539423:role/auctionpro/bidder-preview/oac-import-operator
source_profile = devAdmin
role_session_name = auctionpro-oac-import
duration_seconds = 900
credential_cache = memory
region = ca-central-1
cli_history = disabled
EOF
AWS_CONFIG_FILE="$task_config" AWS_CLI_SESSION_ID_DISABLED=true AWS_PAGER='' \
  /tmp/auctionpro-awscli-review/aws/dist/aws sts get-caller-identity \
  --profile auctionpro-oac-import-operator --region ca-central-1 --no-cli-pager
```

Expect account `373130539423` and ARN
`arn:aws:sts::373130539423:assumed-role/oac-import-operator/auctionpro-oac-import`.
Trace the first real session's file-open behavior without tracing credential contents; stop on any
AWS-directory write attempt. Use this same temporary configuration and CLI for any authorized
operator command. Each CLI invocation may obtain its own session; a checked session does not prove
the identity or persistence behavior of every later invocation. Remove only this procedure's
temporary config afterward. The 30-minute policy window can expire during review; do not silently
extend it. The real role, assumed session and actual CloudFormation context remain unverified.

**Role issuance evidence - 2026-12-03 UTC.** The owner explicitly authorized agent-run creation
and verification of the two roles in account `373130539423`. The agent verified the `devAdmin`
identity and both role names were absent immediately before creation. Access Analyzer returned
no findings on the materialized operator policy. The agent created `oac-execution` with the
CloudFormation service trust and exact-preview-OAC read policy, and `oac-import-operator` with
`devAdmin` trust and the reviewed policy. The operator's create, execute and PassRole grants expire
at `2026-12-03T05:44:44Z`. Readback confirmed each role's path, exact trust and sole inline policy,
no attached managed policies and no permissions boundary. These checks do not establish the effect
of organization controls or prove the permissions needed for an actual import.

The isolated AWS CLI 2.42.0 assumed the operator role using memory credential caching; the returned
identity matched the expected account and role. The traced identity request showed no AWS-directory
write attempts; this is not proof of all persistence paths or later sessions. The temporary config
and trace were removed. No CloudFormation stack or change set was created. The roles remain in the
account; an expired grant does not delete the operator role. Grant extension, import and deployment
were not part of this authorization.

**Preparation and review sequence, not authorization to execute.**

1. Recheck the approved account and non-root administrator, the absent stack and role names, the
   exact preview OAC and configuration, and whether the globally scoped OAC is already managed by
   a stack in another Region. Preserve the current OAC inventory and reviewed template.
2. When the deployed changes are explicitly authorized, create and inspect the service and operator roles with their reviewed
   trust and policies. Confirm that the operator has no additional grants and that its memory-only
   session has the expected assumed-role ARN. Confirm the service role has only the preview read.
   An actual effective-permission review, including applicable organization controls, is required.
3. When change-set creation is explicitly authorized, use the bootstrapless
   synthesized template, named service role, `IMPORT` type and the exact mapping above. Use the
   operator role, not the administrator, with a unique client token. Stop on an uncertain response;
   inspect state before retrying. A failed request must not trigger automatic policy broadening.
4. Inspect the returned change-set ID and complete description, role, original template, physical
   ID mapping and stack events. Confirm exactly one import and no other changes before any
   authorized execution. A change-set name alone does not prove its contents or ownership.
5. After authorized execution, inspect terminal status, events, stack resource physical ID and
   independently read OAC configuration. Review and authorize drift detection, then
   record its actual outcome. Stop on mismatch or rollback uncertainty and use the recovery table.

This is a plan with unresolved effective permissions and cross-Region ownership evidence, not a
tested runbook or a claim that the candidate will work. AWS's
[CloudFormation authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudformation.html)
documents the change-set name condition and resource scopes.

**Initial creator and service-role candidates.** A dedicated creator's only OAC grant can be the
following action, which AWS's authorization reference requires on `*`:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": "cloudfront:CreateOriginAccessControl",
    "Resource": "*",
    "Condition": { "DateLessThan": { "aws:CurrentTime": "2030-01-01T00:00:00Z" } }
  }]
}
```

For the unexpired create-only policy alone, IAM simulation allowed creation and implicitly denied
OAC get, update and delete on both the existing OAC and a synthetic preview ID. A separate
synthetic expiry simulation allowed a request before the example expiry and implicitly denied it at
expiry, afterward and with missing time context. IAM Access Analyzer returned no findings. The
2030 timestamp is a synthetic test value, not an operational expiry; an administrator must set
and validate a short real window. The conditional allow does not constrain configuration, name,
number created, or permissions from other policies. An independent administrator must control
issuance and revocation and review all effective permissions; a separate read-only reviewer can
inspect the created resource after its exact ID is known. The creation response and account
inventory must be reconciled if the response is uncertain; do not retry blindly.

One concrete role candidate is path `/auctionpro/bidder-preview/`, name `oac-creator`, with the
time-limited create-only policy as its sole identity policy and no managed policies. The candidate
trust below allows the previously verified IAM user to assume it; an administrator must separately
create and inspect the role, choose the real expiry, verify no other grants or boundary surprises,
and restrict role administration. Trusting this user does not constrain its separate administrator
session or protect against an administrator changing the role. Do not run the creation from the
administrator profile when testing least privilege; verify the assumed role ARN first.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "AWS": "arn:aws:iam::373130539423:user/devAdmin" },
    "Action": "sts:AssumeRole"
  }]
}
```

Access Analyzer returned no findings for this candidate trust; no role was created. The exact role
name must be checked in IAM immediately before creation because IAM role names are account-wide,
regardless of path. A role session and any resource-changing command require their own approved
identity and operation and must follow the verified memory-only session procedure.

The first proposed resource-changing slice is limited to creating this IAM role with a create-only
grant expiring 30 minutes after issuance, then creating the one OAC whose request body appears
above through a short-lived assumed-role session. Verify the role and policies, assumed identity,
OAC ID and configuration; stop on mismatch or uncertainty. This creates account-wide IAM and
CloudFront resources and consumes OAC quota, but does not create a distribution or publish a
website. It does not import the OAC or approve later deployment. Role cleanup or extension and
OAC deletion require review; do not automatically delete either on failure.

**Staged creation evidence - 2026-12-03 UTC.** The owner explicitly authorized this slice. The
agent verified the `devAdmin` identity in account `373130539423`, created the named creator role,
and read back its trust and sole inline create grant, expiring `2026-12-03T05:17:35Z`; no managed
policies were attached. An isolated AWS CLI 2.42.0 assumed the role with memory credential caching
and session telemetry disabled. Its traced identity request showed no AWS-directory write attempts,
but this is not proof of every possible persistence path. The verified assumed role created OAC
`EW61BKQ768Z18`. An independent administrator read matched the request above, and the inventory
still included the pre-existing OAC `E3MXXDOQIRABBK`. Both new resources remain in the account.
This evidence does not establish import permissions or authorize import, deployment, grant extension
or cleanup.

Earlier read-only account checks found neither `AuctionProBidderPreviewOac` nor
`AuctionProBidderPreview` in `ca-central-1`, no OAC named
`auctionpro-bidder-preview-373130539423-ca-central-1`, and no IAM role named `oac-execution`.
These point-in-time checks do not reserve names, establish ownership of other resources, or
authorize creation. Recheck them and the approved caller identity immediately before any change.

The candidate OAC import service role trusts only the CloudFormation service principal:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Service": "cloudformation.amazonaws.com" },
    "Action": "sts:AssumeRole"
  }]
}
```

Access Analyzer reported no findings for this trust policy. It does not itself restrict which
stack can use the role. A CloudFormation service role can be reused by an authorized stack
operator without a fresh `iam:PassRole` grant, so constrain stack and change-set operations and
inspect any existing association before use. The [CloudFormation extension trust example](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/cross-service-confused-deputy-prevention.html)
uses a different service principal and applies to registry extensions; it does not establish that
the same source conditions are supplied for this stack service role. Do not assume those conditions
work here. Trust validation and simulations do not prove the actual role's effective permissions.

This is not an approved or tested import procedure. A create-only grant still authorizes creation of
an OAC anywhere in the account; restrict its holder and time window and review account-wide impact.
The CloudFormation import mapping, service role permissions, failed-import recovery, stack
and cross-stack lifecycle, ownership and deletion controls remain to be proven. In particular,
import is not an automatic cleanup path. Review a complete scoped bootstrap and deploy-role policy,
distribution containment, publisher boundary, OIDC and human publisher separately. See
[CloudFormation manual import](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-manually.html).

This list is an investigation starting point, not a claim that CloudFormation will succeed or that
these are the only calls needed. AWS's [CloudFront authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudfront.html)
identifies the supported ARN and condition keys. Do not treat the example publisher boundary as a
boundary on the execution role.

**Proposed creation order.** To handle resource IDs that do not exist yet, an independent IAM
administrator first creates a dedicated customer-managed boundary with an explicit deny of all
actions on all resources. A deny-all boundary is deliberately inactive for publishing. The
reviewed execution policy requires that exact boundary on the publisher role and cannot edit,
replace or delete it or its policy versions. The stack then creates its resources and the bounded
role. After the operator verifies the account, bucket and distribution from the completed stack,
the independent administrator reviews the exact-resource publisher policy above and makes it the
boundary's default version. Only after reviewing the trust, all other applicable policies and
denial cases should a permitted publisher be enabled. A failed step leaves publishing disabled or
the environment untrusted until reviewed; do not automatically broaden or remove the boundary.

The initial policy body is:

```json
{
  "Version": "2012-10-17",
  "Statement": [{ "Effect": "Deny", "Action": "*", "Resource": "*" }]
}
```

Use a dedicated boundary: changing the default policy version affects every identity using that
policy. Restrict who can edit it, set its default version or alter its attachments, and verify that
no other identity uses it before an update. Review new exact IDs and deny publishing during any
bucket or distribution replacement; preserve old assets and rollback evidence. The final boundary
contains scoped allows, so its implicit denies do not necessarily restrict a same-account
resource-based policy granting directly to an assumed-role session. Review resource policies and
effective access as well; see [AWS's boundary evaluation rules](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html).
The initial explicit deny and both policy stages have not been checked against deployed AWS.

The local stack now names the S3 origin `auctionpro-bidder-preview-ACCOUNT-ca-central-1`, allowing
the execution policy to name that exact bucket. For the selected account the expected name is
`auctionpro-bidder-preview-373130539423-ca-central-1`. S3 bucket names are globally shared within
the AWS partition; a name or ownership conflict must be investigated, never automatically adopted
or overwritten. The fixed name also prevents CloudFormation from replacing the bucket under the
same name while the old one exists; retained data and any replacement need an explicit migration
and review. This is a locally tested template change, not evidence that the name is available or
the deployed bucket is safe.

The pending `head-bucket` check can establish that the named bucket is accessible and owned by the
expected account when it succeeds. An error, including 403 or 404, does not establish that the
globally shared name is available; report its exact safe error and investigate any conflict before
creation. A successful check indicates an existing bucket, not authorization to adopt it.

**First operator review step.** Before any account inspection, the owner must approve the
non-production account ID, `ca-central-1` region and a named non-root CLI profile. The owner then
runs the following read-only identity check locally, replacing `PROFILE` with that profile name:

```sh
aws sts get-caller-identity --profile PROFILE --region ca-central-1 --output json --no-cli-pager
```

Compare `Account` with the approved account and confirm `Arn` is a non-root identity. Stop if
either differs, access fails, or the profile is unavailable. Share only the account and identity
ARN and a safe error category; do not share credentials, tokens, configuration files or environment
contents. The next read-only commands must be prepared for that verified target; they should
inspect the existing `CDKToolkit` stack, bootstrap-role trust and policies, and the GitHub OIDC
provider without creating or modifying them. An absent stack or provider is a finding, not
permission to create one. The identity check does not approve deployment, bootstrap, changes to
IAM or any billable resource. The account may already have billable resources and charges.

After the identity check matches, the following read-only inventory can be run with the same
approved `PROFILE` and `ACCOUNT`. Substitute the literal account ID and profile; do not use a
different identity without repeating the approval and identity check. The stack query deliberately
omits stack parameters and outputs, which could contain unrelated account information:

```sh
aws cloudformation describe-stacks --stack-name CDKToolkit --profile PROFILE --region ca-central-1 --query 'Stacks[0].{Name:StackName,Status:StackStatus,Role:RoleARN,TerminationProtection:EnableTerminationProtection}' --output json --no-cli-pager
aws cloudformation list-stack-resources --stack-name CDKToolkit --profile PROFILE --region ca-central-1 --query 'StackResourceSummaries[].{LogicalId:LogicalResourceId,PhysicalId:PhysicalResourceId,Type:ResourceType,Status:ResourceStatus}' --output json --no-cli-pager
aws iam get-open-id-connect-provider --open-id-connect-provider-arn arn:aws:iam::ACCOUNT:oidc-provider/token.actions.githubusercontent.com --profile PROFILE --region ca-central-1 --query '{Url:Url,Audiences:ClientIDList}' --output json --no-cli-pager
```

These commands may return access-denied or not-found results; report the error category, do not
change access or create a missing resource. The inventory identifies bootstrap resources but does
not establish their trust or permissions. After reviewing it, prepare targeted reads for the actual
deploy, file-publishing and execution roles and their attached and inline policies. Those reads
must use the returned resource names and account identity, not assumed defaults. Redact any
unrelated sensitive details before sharing; never share credentials or tokens.

**Operator evidence, 2026-12-02.** The owner selected non-production account `373130539423`,
region `ca-central-1` and profile `devAdmin`. The owner-run STS identity check returned the
matching account and non-root IAM user `devAdmin`. Owner-run `describe-stacks` and
`list-stack-resources` reported that the stack named `CDKToolkit` does not exist in that region;
`get-open-id-connect-provider` reported the GitHub provider does not exist in that account. This
does not prove the absence of bootstrap resources created under a different stack name or qualifier,
or establish that the account has no other resources. No creation or modification was performed.
The owner subsequently checked `/cdk-bootstrap/hnb659fds/version` in the region and the expected
`cdk-hnb659fds-cfn-exec-role-373130539423-ca-central-1` IAM role; both were reported absent. These
specific findings do not rule out other bootstrap or account resources. Reconcile any existing
resources before choosing a bootstrap path. The GitHub provider would need a separately reviewed
setup before the current OIDC trust can be used. Deployment and IAM changes remain separate gates.

**Candidate GitHub provider setup for review.** The current role's federated principal expects an
IAM OIDC provider in this account with issuer `https://token.actions.githubusercontent.com` and
audience `sts.amazonaws.com`. The provider is an account-level shared resource, not owned by the
preview stack; inventory consumers and define its owner before creating, modifying or deleting it.
The current role cannot be created with this provider trust until a matching provider exists.
The owner created GitHub environment `integration` and ran read-only GitHub API checks: selected
branch policies are enabled, and the returned rule list contains one branch rule, `main`. Review
repository and branch protection before use; the environment must
restrict deployments to the intended protected branch and
exclude pull-request refs; review who can change the environment, workflows and branch rules.
The OIDC subject alone does not establish these protections. Environment protection availability
depends on the repository's visibility and GitHub plan; verify the actual settings rather than
assuming the feature is active. See [GitHub environment rules](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
and [GitHub environment availability](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
AWS supports obtaining the certificate thumbprint automatically when creating a provider; review
the chosen deployment mechanism and current [AWS OIDC guidance](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_create_oidc.html).
No provider creation is authorized by this draft. The current CI has no AWS deployment job, and
the human-operated publisher requires its own reviewed identity.

**Owner-run checks, 2026-12-02.** The GitHub branch endpoint reported `protected: false` and
branch protection disabled for `main`; required status-check enforcement was off. Review applicable
repository rulesets and access separately, and establish the agreed branch and workflow safeguards
before enabling publisher trust. The attempted S3 `head-bucket` command failed local argument
validation because its options were entered as separate shell commands. It returned no evidence
about bucket ownership or name availability; retry with all arguments in one command.
The corrected owner-run `head-bucket` returned `404 Not Found`. AWS documents that this generic
response can also indicate insufficient access, so it does not prove the name is available or
establish ownership. Handle a creation conflict as a stop for investigation, not adoption.

**GitHub access review.** A later authenticated read confirmed the repository is private and the
caller has admin permission. GitHub returned HTTP 403 with an upgrade-or-public-repository message
for both active branch rules and branch protection. The integration environment API returned its
selected-branches configuration, but that response alone does not prove enforcement. GitHub's
[environment availability documentation](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
states that deployment branches in private repositories require Pro, Team or Enterprise. Review
the actual plan and demonstrate effective enforcement before trusting this environment for OIDC;
do not expose the repository or purchase a plan without an owner decision. The branch protection
and workflow access review remains open.

The owner subsequently made the repository public. Authenticated reads confirmed public visibility,
an `integration` selected-branch policy listing only `main`, and initially no active branch rules.
The sole collaborator returned was the repository owner. Branch protection was then configured
and read back: pull requests and the existing `Build and check previews` Actions check are
required for everyone, including administrators; force pushes and branch deletion are disabled.
The required approval count is zero, so independent review is not enforced. A successful readback
does not demonstrate an attempted bypass is denied or that the environment rule is effective;
review workflow and environment administrators and verify enforcement before OIDC trust.

GitHub issue #3 was retrieved and remains open. Its former cost-estimate acceptance criterion
conflicted with the owner's subsequent version 0.6 decision. It was corrected to remove that
requirement, and a readback confirmed the issue remains open with its other criteria intact.

For the currently configured shared branch, prepare `integration` with **Selected branches and
tags**, one **Branch** rule `main`, and no pull-request or tag rules. Review protection of `main`
and who can change workflow files or environment settings separately. A GitHub workflow that
references a missing environment can create it without protection rules; create and verify the
restricted environment before enabling a deployment workflow or OIDC trust. If repository plan or
permissions prevent the restriction, stop and resolve the access controls before use. Creating
the GitHub environment does not create an AWS resource or enable the current CI to deploy.

Before preparing a deploy command, establish an approved account and non-root profile, inspect the
existing bootstrap and OIDC provider through user-operated AWS commands, and compare their actual
policies and trust with this proposal. Produce and review the exact execution policy and boundary,
including supported conditions and lifecycle operations; validate policy syntax and inspect a
CloudFormation change set or CDK diff. Verify effective permissions and denial cases in the isolated
synthetic account. IAM Access Analyzer validation and local synthesis do not establish effective
permissions or a successful deployment. Do not weaken policies simply to get a deployment through.

The deployment gate remains open: review resource cleanup as required by the first-release spec;
preserve a known-good artifact; confirm GitHub protections,
publisher identity, scoped bootstrap and execution permissions, and operator-led synthetic HTTPS,
origin-denial, route, concurrency and rollback checks. CloudFront is global and can incur charges.
Provisioning and deployed verification require the separate account, region and profile approval
described in `AGENTS.md`. Issue #3 has since been retrieved and its superseded cost criterion
corrected; it remains open, and implementation and verification evidence must still be recorded.

**Recovery and evidence.** Preserve a known-good archive and its digest outside the mutable served
objects. Roll back by republishing that archive through the same ordering, invalidation and smoke
checks; if recovery fails, mark the environment untrusted and stop promotion. Teardown is an
operator action after evidence and required artifacts are preserved. It must explicitly address
the distribution, origin, retained objects, deployment identity and shared bootstrap resources;
never automatically delete shared bootstrap resources. Existing spec requirements and the
operator-led AWS approval and identity checks apply before any deployed operation.

**Testing seams.** Locally test routing decisions at the function boundary, including deep links,
query strings, unknown paths and missing asset paths; assert synthesized access policies and
distribution configuration; exercise artifact identity, publication ordering and failure/retry
using controlled test doubles. In the synthetic deployed environment, independently check HTTPS,
direct origin denial, preview labeling, deep-link refresh, missing assets, deployed identity,
repeat deployment and rollback or forward-fix. Record the exact revision and results. Local checks
do not prove deployed security or release readiness.

### Candidate implementation breakdown - for review, not published

Each ticket is a proposed bounded outcome, not authorization to implement. Final dependencies and
testing seams require review after the remaining decisions.

1. **Finalize delivery contract.** Confirm account, region, public-preview
   labeling, artifact and rollback
   behavior, roles, logging and teardown. Acceptance: owner reviews versioned specification and
   testing seams; no resources created. Blocks implementation below.
2. **CDK tracer foundation and local checks.** Depends on 1. Define hosting stack
   boundaries, private origin, distribution, default certificate and narrowly scoped execution
   permissions. Acceptance: local synthesis and assertions cover policies, region, routing and
   deletion behavior; no live changes. Bootstrap itself is a separate operator action.
3. **Build and artifact delivery.** Depends on 1 and the foundation contract in 2. Produce one
   identifiable artifact and a controlled delivery workflow with scoped identity, cache ordering and
   rollback. Acceptance: meaningful workflow/artifact tests demonstrate identity, route/asset and
   failure behavior; no pull-request deployment credentials. Can proceed alongside finalization of
   2 only after their shared contracts are fixed.
4. **Operator-led synthetic tracer verification.** Depends on 2 and 3, reviewed permissions,
   approved account/region/profile. Review synthesized changes, verify
   caller identity and execute deployment under the user-operated policy. Acceptance: evidence of
   HTTPS, private origin, version, routing, asset failures, repeat deployment,
   rollback or forward-fix rehearsal; preserve evidence and document teardown.
   Production release remains a separate decision.
