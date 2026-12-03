# Bidder preview hosting foundation

This local CDK foundation synthesizes a CloudFront distribution, navigation function and private
S3 origin in `ca-central-1`. It does not upload a preview or authorize a deployment. CloudFront
caching is disabled until the artifact-delivery slice implements the reviewed cache contract.

From the repository root, run:

```sh
npm ci
npm run test:frontend-infra
npm run typecheck:frontend-infra
npm run synth:frontend-infra
```

Synthesis needs no AWS credentials. The template retains the origin bucket on stack deletion or
replacement; preserve required evidence and deliberately handle retained objects during teardown.
Review bootstrap and execution permissions, artifact delivery and the deployment gate in the
[delivery proposal](../../docs/architecture/frontend-delivery-proposal.md) before any AWS operation.
