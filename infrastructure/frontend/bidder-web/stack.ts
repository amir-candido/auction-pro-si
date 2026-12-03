import { readFileSync } from 'node:fs';
import { BootstraplessSynthesizer, CfnOutput, CfnParameter, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as iam from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';

export class OriginAccessControlStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, { ...props, analyticsReporting: false, synthesizer: new BootstraplessSynthesizer() });
    const oac = new cloudfront.CfnOriginAccessControl(this, 'OriginAccessControl', {
      originAccessControlConfig: {
        name: `auctionpro-bidder-preview-${this.account}-${this.region}`,
        originAccessControlOriginType: 's3',
        signingBehavior: 'always',
        signingProtocol: 'sigv4',
      },
    });
    oac.applyRemovalPolicy(RemovalPolicy.RETAIN);
  }
}

export class FrontendStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps, stage?: 'baseline' | 'import' | 'ready' | 'operator') {
    super(scope, id, stage ? { ...props, analyticsReporting: false, synthesizer: new BootstraplessSynthesizer() } : props);

    const bucket = new s3.Bucket(this, 'PreviewOrigin', {
      bucketName: `auctionpro-bidder-preview-${this.account}-${this.region}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const router = new cloudfront.Function(this, 'Router', {
      code: cloudfront.FunctionCode.fromInline(readFileSync(new URL('./routing.js', import.meta.url), 'utf8')),
    });
    const originAccessControlId = new CfnParameter(this, 'OriginAccessControlId', {
      type: 'String',
      description: 'ID of the separately managed preview origin access control',
      allowedPattern: '^[A-Z0-9]+$',
    });
    if (stage === 'baseline') return;
    const originAccessControl = cloudfront.S3OriginAccessControl.fromOriginAccessControlId(
      this, 'OriginAccessControl', originAccessControlId.valueAsString,
    );
    const originBucket = stage === 'import' ? s3.Bucket.fromBucketAttributes(this, 'ImportOrigin', {
      bucketArn: bucket.bucketArn, bucketRegionalDomainName: bucket.bucketRegionalDomainName,
    }) : bucket;
    const origin = origins.S3BucketOrigin.withOriginAccessControl(originBucket, { originAccessControl });
    const distribution = new cloudfront.Distribution(this, 'PreviewDistribution', {
      defaultBehavior: {
        origin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        functionAssociations: [{ eventType: cloudfront.FunctionEventType.VIEWER_REQUEST, function: router }],
      },
      additionalBehaviors: {
        'assets/*': {
          origin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        },
      },
    });
    const cfnDistribution = distribution.node.defaultChild as cloudfront.CfnDistribution;
    cfnDistribution.addPropertyOverride('DistributionConfig.ViewerCertificate.CloudFrontDefaultCertificate', true);
    if (stage) cfnDistribution.applyRemovalPolicy(RemovalPolicy.RETAIN);
    if (stage === 'import') return;
    if (stage === 'operator') {
      new CfnOutput(this, 'PreviewUrl', { value: `https://${distribution.distributionDomainName}` });
      new CfnOutput(this, 'PreviewBucket', { value: bucket.bucketName });
      new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
      return;
    }
    const publisherBoundary = new CfnParameter(this, 'PublisherBoundaryArn', {
      type: 'String',
      description: 'ARN of the separately administered publisher permissions boundary',
      allowedPattern: '^arn:[a-z0-9-]+:iam::[0-9]{12}:policy/.+$',
    });
    const publisher = new iam.Role(this, 'Publisher', {
      path: '/auctionpro/bidder-preview/',
      permissionsBoundary: iam.ManagedPolicy.fromManagedPolicyArn(this, 'PublisherBoundary', publisherBoundary.valueAsString),
      assumedBy: new iam.WebIdentityPrincipal(
        `arn:${this.partition}:iam::${this.account}:oidc-provider/token.actions.githubusercontent.com`,
        { StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': 'repo:amir-candido/auction-pro-si:environment:integration',
        } },
      ),
    });
    publisher.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:GetObject', 's3:PutObject'],
      resources: [bucket.arnForObjects('assets/*'), bucket.arnForObjects('index.html'), bucket.arnForObjects('version.json')],
    }));
    publisher.addToPolicy(new iam.PolicyStatement({
      actions: ['cloudfront:GetDistribution', 'cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
      resources: [distribution.distributionArn],
    }));
    publisher.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:PutObject', 's3:DeleteObject', 's3:GetObject'],
      resources: [bucket.arnForObjects('control/publish.lock')],
    }));
    new CfnOutput(this, 'PreviewUrl', { value: `https://${distribution.distributionDomainName}` });
    new CfnOutput(this, 'PreviewBucket', { value: bucket.bucketName });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new CfnOutput(this, 'PublisherRoleArn', { value: publisher.roleArn });
  }
}
