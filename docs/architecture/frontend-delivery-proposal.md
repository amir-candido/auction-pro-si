# Frontend tracer delivery design - draft for review

This is a proposal for issue #3, not an approved design or authorization to provision AWS
resources. The owner has agreed to TypeScript for CDK and confirmed a separate non-production
AWS account. On 2026-12-02 the owner accepted Canada (Central), `ca-central-1`, for the origin
and stated a $50 monthly budget; the currency was not specified. The account
identity, region and resource impact require review before deployed AWS commands.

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
   the preview distribution; this requires a local CDK change and behavioral synthesis tests.
4. For replacement, repeat creation and exact-ID policy review for the new OAC, keep both IDs
   permitted only as necessary through the reviewed switch and rollback window, then retire the old
   preview OAC deliberately after checking references and preserving evidence. Retention and cleanup
   are explicit operator decisions. Never reuse or delete the pre-existing account OAC.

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

GitHub issue #3 was retrieved and remains open. Its acceptance criteria still call for estimated
ongoing and per-run costs, which conflicts with the owner's subsequent version 0.6 decision to
remove the cost-review requirement. The issue needs a narrowly scoped correction before its
criteria can be used as the current delivery contract; it has not been changed or closed.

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
