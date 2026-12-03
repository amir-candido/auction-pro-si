# Frontend tracer delivery design - draft for review

This is a proposal for issue #3, not an approved design or authorization to provision AWS
resources. The owner has agreed to TypeScript for CDK and confirmed a separate non-production
AWS account. On 2026-12-02 the owner accepted Canada (Central), `ca-central-1`, for the origin
and stated a $50 monthly budget; the currency was not specified. The account
identity, region, cost estimate and resource impact require review before deployed AWS commands.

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

## Cost and lifecycle - deferred

On 2026-12-02 the owner asked to skip cost estimation for now and proceed with the rest of the
delivery design. The accepted first-release spec still requires an estimated ongoing and per-run
cost review before provisioning; this deferral does not remove that existing deployment gate.
The owner wants the minimum practical cost needed for verification. Eventually estimate recurring and
per-deployment costs before provisioning using current AWS prices and
explicit assumptions for S3 storage and requests, CloudFront requests and transfer, invalidations,
DNS, logging, GitHub Actions and CDK bootstrap resources. Free-tier eligibility and current account
usage are unknown; do not assume either. Use the planning scenario below, then document
resource tags, cost monitoring, ownership, stop/restart options and deliberate teardown, including
evidence preservation and treatment of retained S3 objects. CloudFront and other services can
continue to incur charges even when nobody is actively using the preview.

## Open decisions and verification

- Cost estimation is deferred at the owner's request. Before provisioning, reconcile the existing
  cost-review requirement in the first-release spec; confirm budget currency if a comparison is made.
  Before future API work, confirm the authoritative
  hosted zone, account ownership and DNS change process without affecting the existing website.
- Confirm region and any data-location requirements; verify service availability and cost.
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

- Recommend `ca-central-1` for the S3 origin in the separate non-production account, subject to
  cost and region approval. CloudFront is global; this is not a Canadian-only delivery or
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
| S3 storage | Approximately $0.025/month for 1 GB at an independently published `ca-central-1` rate; verify the current AWS regional rate before approval. Requests and bootstrap storage are extra. |
| CloudFront | Pay-as-you-go allowances are published as 1 TB transfer and 10 million requests monthly, shared as applicable; account or organization consumption and eligibility are unknown, so do not assume a $0 bill. Price viewer geography and usage outside allowances. A separate Free flat-rate plan exists with different eligibility, usage limits and behavior; evaluate it before selecting a pricing model. |
| Invalidations | First 1,000 paths per account per month are free under pay-as-you-go; shared account usage and the selected pricing model matter. |
| Route 53 | The frontend tracer uses the CloudFront hostname and needs no DNS record. Future API DNS costs require review. |
| Certificates | The frontend uses CloudFront's default certificate. Future API certificate and renewal costs require review. |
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
cooperative locking, and the script's operator profile is not yet connected to the OIDC role.
AWS documents that the default CDK CloudFormation execution role uses AdministratorAccess without
a permissions boundary; choose and review a suitably scoped execution policy and boundary before
bootstrap rather than relying on that default. The actual account bootstrap state, deployer and
execution policies, service permissions and role-passing constraints remain unverified.
See [AWS CDK security guidance](https://docs.aws.amazon.com/cdk/v2/guide/best-practices-security.html)
and [S3 conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html).

#### Local permission and bootstrap review - 2026-12-02

This is a review proposal, not a validated IAM policy or permission to bootstrap. The local
`AuctionProBidderPreview` synthesis uses region `ca-central-1` and an unresolved account. It
contains an S3 bucket and policy, a CloudFront function, origin access control and distribution,
and an IAM publisher role with an inline policy. The bucket is retained on stack deletion. The
assembly uses the default `hnb659fds` bootstrap qualifier, references its deploy, file-publishing,
lookup and CloudFormation execution roles, and has a file asset for the template. It contains no
Docker image asset. The current local bootstrap template also defines an image-publishing role and
other shared resources; their presence does not mean this stack needs image publication. Review
the actual existing bootstrap before any update, since it may serve other stacks.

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
permissions separately. The generated bucket and publisher role names and distribution ID are not
known from this account-independent synthesis; a policy claiming exact resource-level restrictions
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
  "Resource": "arn:aws:iam::ACCOUNT:role/PUBLISHER_ROLE_NAME",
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

Candidate CloudFormation execution-policy action groups to review against the actual provider
lifecycle are:

| Resource | Candidate actions and intended scope | Open work |
| --- | --- | --- |
| S3 origin | `s3:CreateBucket`, `s3:GetBucketLocation`, `s3:GetBucketPublicAccessBlock`, `s3:PutBucketPublicAccessBlock`, `s3:GetBucketPolicy`, `s3:PutBucketPolicy`, `s3:DeleteBucketPolicy`; scope bucket operations to the approved preview bucket. | Confirm all provider read, tagging, rollback and deletion actions actually needed. The generated bucket name is unknown before creation; define a safe naming and replacement procedure before granting a pattern. Retention and later object deletion need a separate operator decision. |
| CloudFront function | `cloudfront:CreateFunction` on `*`; `cloudfront:DescribeFunction`, `cloudfront:GetFunction`, `cloudfront:UpdateFunction`, `cloudfront:PublishFunction`, `cloudfront:DeleteFunction` on the approved function ARN. | Verify handler and tag actions, including `AutoPublish`, and name/replacement constraints. |
| CloudFront distribution | `cloudfront:CreateDistribution` on `*`; `cloudfront:GetDistribution`, `cloudfront:GetDistributionConfig`, `cloudfront:UpdateDistribution`, `cloudfront:DeleteDistribution` on the approved distribution ARN. | The distribution ID is assigned at creation; review how the initial role can complete creation and rollback before exact-ID permissions are possible. Review required tagging and managed cache-policy reads. |
| Origin access control | `cloudfront:CreateOriginAccessControl` on `*`; `cloudfront:GetOriginAccessControl`, `cloudfront:GetOriginAccessControlConfig`, `cloudfront:UpdateOriginAccessControl`, `cloudfront:DeleteOriginAccessControl` on the approved OAC ARN. | The OAC ID is assigned at creation, and AWS lists no tag condition for these actions. Initial creation, rollback and replacement require explicit containment and review. |
| Publisher IAM role | `iam:CreateRole` with the boundary condition above; candidate role-scoped `iam:GetRole`, `iam:PutRolePolicy`, `iam:GetRolePolicy`, `iam:DeleteRolePolicy`, `iam:UpdateAssumeRolePolicy`, `iam:DeleteRole`. | Confirm tagging, policy lifecycle and other provider calls, trust constraints and prevention of changes to boundary policy and versions. |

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

Before preparing a deploy command, establish an approved account and non-root profile, inspect the
existing bootstrap and OIDC provider through user-operated AWS commands, and compare their actual
policies and trust with this proposal. Produce and review the exact execution policy and boundary,
including supported conditions and lifecycle operations; validate policy syntax and inspect a
CloudFormation change set or CDK diff. Verify effective permissions and denial cases in the isolated
synthetic account. IAM Access Analyzer validation and local synthesis do not establish effective
permissions or a successful deployment. Do not weaken policies simply to get a deployment through.

The deployment gate remains open: review estimated recurring and per-run cost and resource cleanup
as required by the first-release spec; preserve a known-good artifact; confirm GitHub protections,
publisher identity, scoped bootstrap and execution permissions, and operator-led synthetic HTTPS,
origin-denial, route, concurrency and rollback checks. CloudFront is global and can incur charges.
Provisioning and deployed verification require the separate account, region and profile approval
described in `AGENTS.md`. GitHub issue #3 could not be retrieved during this local review, so its
body and tracker evidence remain unreconciled.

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
   testing seams; no resources created. Blocks implementation below. Cost estimation is deferred;
   reconcile the existing pre-provisioning cost-review requirement at the deployment gate.
2. **CDK tracer foundation and local checks.** Depends on 1. Define hosting stack
   boundaries, private origin, distribution, default certificate and narrowly scoped execution
   permissions. Acceptance: local synthesis and assertions cover policies, region, routing and
   deletion behavior; no live changes. Bootstrap itself is a separate operator action.
3. **Build and artifact delivery.** Depends on 1 and the foundation contract in 2. Produce one
   identifiable artifact and a controlled delivery workflow with scoped identity, cache ordering and
   rollback. Acceptance: meaningful workflow/artifact tests demonstrate identity, route/asset and
   failure behavior; no pull-request deployment credentials. Can proceed alongside finalization of
   2 only after their shared contracts are fixed.
4. **Operator-led synthetic tracer verification.** Depends on 2 and 3, reviewed cost requirements and permissions,
   approved account/region/profile. Review synthesized changes, verify
   caller identity and execute deployment under the user-operated policy. Acceptance: evidence of
   HTTPS, private origin, version, routing, asset failures, repeat deployment,
   rollback or forward-fix rehearsal and observed cost; preserve evidence and document teardown.
   Production release remains a separate decision.
