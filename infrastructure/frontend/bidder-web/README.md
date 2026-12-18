# Bidder preview hosting foundation

This local CDK foundation synthesizes a CloudFront distribution, navigation function and private
S3 origin in `ca-central-1`. It does not upload a preview or authorize a deployment. CloudFront
does not cache the entry and marker; the separate `assets/*` behavior permits immutable caching.

From the repository root, run:

```sh
npm ci
npm run test:frontend-infra
npm run typecheck:frontend-infra
npm run synth:frontend-infra
npm run synth:frontend-oac
```

Synthesis needs no AWS credentials. The template retains the origin bucket on stack deletion or
replacement; preserve required evidence and deliberately handle retained objects during teardown.
The bucket name includes the target account and region so deployment permissions can be scoped.
Review any existing bucket with that name; a fixed name also requires a deliberate migration if
the bucket must be replaced. Local synthesis does not establish name availability or ownership.
The stack requires `OriginAccessControlId` for a separately managed preview OAC and does not
create one. The parameter checks ID format only; it does not verify ownership, configuration or
that the control is dedicated to this preview. The separate OAC stack synthesizes a retained,
S3-signing OAC definition. Its import and drift check succeeded for the preview OAC; replacement
and cleanup remain unverified, and no deployment procedure is supplied here. Run the two synthesis commands
sequentially because both use the default CDK output directory.
The OAC import template has no outputs: CloudFormation rejected adding an output during import.
After a successful import, obtain the OAC ID from the stack resource instead.
The OAC app uses CDK's bootstrapless synthesizer and supports no assets; this removes its template's
bootstrap-version parameter but does not set up or authorize its CloudFormation execution role.
The preview app still uses the normal CDK bootstrap.
Review bootstrap and execution permissions, artifact delivery and the deployment gate in the
[delivery contract](../../../docs/architecture/frontend-and-api.md#bidder-frontend-delivery) before any AWS operation.

The `FrontendStack` class also has local `baseline`, `import` and `ready` synthesis modes for
reviewing staged distribution import and subsequent access setup. They use a bootstrapless
synthesizer. The import and ready stages retain the distribution; only the ready stage adds the
CloudFront bucket grant and bounded publisher. They are test seams, not an approved deployment path.
The baseline deliberately contains an unused OAC parameter and CDK emits a validation warning. The
normal app still synthesizes the full stack; moving to it requires a separately reviewed update and
bootstrap plan.

`operator-app.ts` synthesizes a smaller operator-led preview: private bucket, router and new
distribution, without CDK bootstrap or a GitHub publisher role. It requires the imported OAC ID.
The bucket and distribution are retained, including after failed operations, and need deliberate
cleanup. CloudFormation without a service role uses the operator's permissions, which can be broader
than the resources in this template. The operator-led synthetic preview was deployed and initially
checked on 2026-12-03; see the [handoff](../../../handoff.md). It does not establish a CI/CD workflow
or verify a narrowly scoped execution role. Review subsequent changes and deployed operations separately.

CI packages the bidder build only after checks pass. `preview.tar.gz` contains the build and a
commit marker in the entry HTML; the separate `manifest.json` records the commit, the archive's
SHA-256 and the entry HTML's SHA-256. The archive digest is outside the archive to avoid a
self-reference. This checksum detects changes but does not authenticate the archive or manifest;
retrieve both from the trusted successful CI run. CI retains them for 30 days: preserve a known-good
copy elsewhere before expiry if rollback may be needed.

`deploy.mjs` remains a **draft**, not an approved automated deployment workflow. It published one
synthetic artifact using the approved operator identity; repeat publication, scoped publisher access
and deployed recovery remain unverified. Its order is assets, entry, marker, invalidation, wait, and content
verification. Conditional asset writes protect existing filenames; a matching existing object can be
reused. A failed publication can leave a partially updated preview and must be treated as failed.
The synthesized publisher role trusts the `integration` GitHub environment of
`amir-candido/auction-pro-si`, limits object access to the preview, and limits CloudFront actions
to its distribution. It assumes the account already has the GitHub OIDC provider. GitHub
environment restrictions and branch protection were configured and read back, but their enforcement
and workflow administration still need review: the AWS OIDC environment subject alone does not restrict
branches. No workflow currently assumes this role. The draft script accepts a named non-default
AWS CLI profile for operators, or `--environment EXPECTED_ROLE_NAME EXPECTED_REVISION` for temporary
environment credentials. The latter requires a session token, checks the artifact revision before
AWS calls, and rejects an STS caller outside the named assumed role and target account before any
writes. The caller must obtain the expected revision from a trusted workflow context; matching a
manifest does not itself prove artifact provenance or effective permissions. Those remain to be
verified before enabling automated delivery.
The stack requires the ARN of a separately administered publisher permissions boundary. The
parameter's format check and local synthesis do not verify its contents, account or ownership.
The proposed deny-all-first creation and subsequent exact-resource policy need review; neither
the policy nor deployed permissions have been verified.

Cooperating publisher invocations acquire `control/publish.lock` with a conditional S3 write
before changing preview objects and hold it through verification. This includes rollback through
the same script. A held lock rejects another publisher; it does not queue it. A crash or uncertain
write or delete result can leave a lock behind. An operator must first establish that no publisher
is still running and inspect the lock and target before deliberately removing it, then retry or
restore the retained known-good artifact. Never automatically expire or remove the lock. The lock
does not prevent direct writes or another tool that ignores it; restrict all writers and coordinate
infrastructure changes operationally. The uncontended path ran in the initial publication; contention,
uncertain outcomes and recovery have only been exercised locally with a fake AWS CLI.

The local fake-AWS test covers a failed marker upload followed by restoring the prior artifact; a
failed recovery still leaves the environment untrusted. Bootstrap and execution permissions,
deployed concurrency and rollback remain to be reviewed and verified before relying on them.

For a future preview stop, restart, recovery or teardown, first inventory the live stack, retained
resources, OAC associations and roles. Preserve required artifacts and evidence outside the
resources affected; inspect any publication lock and confirm no publisher is active. Reconcile
out-of-band changes with CloudFormation. A teardown needs a reviewed resource-by-resource plan,
a retention decision and separate authorization; preserve unrelated resources and shared bootstrap
resources. These lifecycle paths have not been exercised.
