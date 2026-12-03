import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { FrontendStack, OriginAccessControlStack } from '../stack.ts';

test('operator preview creates private hosting without a publisher role or bootstrap', () => {
  const template = Template.fromStack(new FrontendStack(new App(), 'Preview', {
    env: { account: '123456789012', region: 'ca-central-1' },
  }, 'operator'));
  template.resourceCountIs('AWS::CloudFront::Distribution', 1);
  template.resourceCountIs('AWS::IAM::Role', 0);
  assert.equal(template.toJSON().Parameters?.BootstrapVersion, undefined);
  const distributionId = Object.keys(template.findResources('AWS::CloudFront::Distribution'))[0];
  template.hasResourceProperties('AWS::S3::BucketPolicy', { PolicyDocument: { Statement: Match.arrayWith([
    Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
    Match.objectLike({ Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' }, Condition: { StringEquals: { 'AWS:SourceArn': { 'Fn::Join': ['', [
      'arn:', { Ref: 'AWS::Partition' }, ':cloudfront::', { Ref: 'AWS::AccountId' }, ':distribution/', { Ref: distributionId }
    ]] } } } }),
  ]) } });
  const resources = template.toJSON().Resources as Record<string, { Type: string; DeletionPolicy?: string }>;
  assert.equal(Object.values(resources).find(r => r.Type === 'AWS::CloudFront::Distribution')?.DeletionPolicy, 'Retain');
  assert.equal(Object.values(resources).find(r => r.Type === 'AWS::S3::Bucket')?.DeletionPolicy, 'Retain');
  assert.ok(template.toJSON().Outputs.PreviewUrl);
});

test('adding the publisher preserves the deployed operator hosting resources', () => {
  const make = (stage: 'operator' | 'ready') => Template.fromStack(new FrontendStack(
    new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }, stage,
  )).toJSON();
  const operator = make('operator');
  const ready = make('ready');
  const added = Object.entries(ready.Resources as Record<string, { Type: string }>).filter(([id]) => !operator.Resources[id]);
  assert.deepEqual(added.map(([, resource]) => resource.Type).sort(), ['AWS::IAM::Policy', 'AWS::IAM::Role']);
  for (const [id] of added) delete ready.Resources[id];
  delete ready.Parameters.PublisherBoundaryArn;
  delete ready.Outputs.PublisherRoleArn;
  assert.deepEqual(ready, operator);
});

test('staged distribution import adds only a retained distribution to the private baseline', () => {
  const make = (stage: 'baseline' | 'import') => Template.fromStack(new FrontendStack(
    new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }, stage,
  )).toJSON();
  const baseline = make('baseline');
  const importing = make('import');
  const distributions = Object.entries(importing.Resources as Record<string, { Type: string; DeletionPolicy?: string }>)
    .filter(([, resource]) => resource.Type === 'AWS::CloudFront::Distribution');
  assert.equal(distributions.length, 1);
  assert.equal(distributions[0][1].DeletionPolicy, 'Retain');
  delete importing.Resources[distributions[0][0]];
  assert.deepEqual(importing, baseline);
  const policy = Object.values(baseline.Resources as Record<string, { Type: string; Properties?: { PolicyDocument?: { Statement: Array<{ Effect: string }> } } }>)
    .find(resource => resource.Type === 'AWS::S3::BucketPolicy');
  assert.deepEqual(policy?.Properties?.PolicyDocument?.Statement.map(statement => statement.Effect), ['Deny']);
});

test('imported distribution has the same configuration as the full preview', () => {
  const make = (stage?: 'import') => Template.fromStack(new FrontendStack(
    new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }, stage,
  ));
  const importDistribution = Object.values(make('import').findResources('AWS::CloudFront::Distribution'))[0] as { Properties: unknown };
  const fullDistribution = Object.values(make().findResources('AWS::CloudFront::Distribution'))[0] as { Properties: unknown };
  assert.deepEqual(importDistribution.Properties, fullDistribution.Properties);
});

test('ready stage preserves the imported distribution and keeps private origin safeguards', () => {
  const make = (stage: 'import' | 'ready') => Template.fromStack(new FrontendStack(
    new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }, stage,
  ));
  const imported = make('import');
  const ready = make('ready');
  const distributionId = Object.keys(ready.findResources('AWS::CloudFront::Distribution'))[0];
  assert.deepEqual(ready.findResources('AWS::CloudFront::Distribution'), imported.findResources('AWS::CloudFront::Distribution'));
  assert.deepEqual(ready.findResources('AWS::CloudFront::Function'), imported.findResources('AWS::CloudFront::Function'));
  assert.deepEqual(ready.findResources('AWS::S3::Bucket'), imported.findResources('AWS::S3::Bucket'));
  ready.hasResourceProperties('AWS::S3::BucketPolicy', { PolicyDocument: { Statement: Match.arrayWith([
    Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
    Match.objectLike({ Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' }, Condition: { StringEquals: { 'AWS:SourceArn': { 'Fn::Join': ['', [
      'arn:', { Ref: 'AWS::Partition' }, ':cloudfront::', { Ref: 'AWS::AccountId' }, ':distribution/', { Ref: distributionId }
    ]] } } } }),
  ]) } });
  ready.resourceCountIs('AWS::IAM::Role', 1);
  ready.hasResourceProperties('AWS::IAM::Role', { PermissionsBoundary: { Ref: 'PublisherBoundaryArn' } });
});

test('preview serves through CloudFront with a private distribution-scoped S3 origin', () => {
  const stack = new FrontendStack(new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } });
  const template = Template.fromStack(stack);
  const distributions = template.findResources('AWS::CloudFront::Distribution');
  const distributionId = Object.keys(distributions)[0];
  template.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true
    }
  });
  template.hasResourceProperties('AWS::S3::BucketPolicy', {
    PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({
      Action: 's3:GetObject', Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' },
      Condition: { StringEquals: { 'AWS:SourceArn': { 'Fn::Join': ['', [
        'arn:', { Ref: 'AWS::Partition' }, ':cloudfront::', { Ref: 'AWS::AccountId' }, ':distribution/', { Ref: distributionId }
      ]] } } }
    })]) }
  });
  template.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({
    Enabled: true, ViewerCertificate: { CloudFrontDefaultCertificate: true },
    DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https', FunctionAssociations: Match.arrayWith([Match.objectLike({ EventType: 'viewer-request' })]) }),
    Origins: Match.arrayWith([Match.objectLike({ OriginAccessControlId: Match.anyValue() })])
  }) });
  const buckets = template.findResources('AWS::S3::Bucket');
  const bucket = Object.values(buckets)[0] as { DeletionPolicy: string; UpdateReplacePolicy: string };
  assert.equal(bucket.DeletionPolicy, 'Retain');
  assert.equal(bucket.UpdateReplacePolicy, 'Retain');
});

test('preview origin has an account and region specific name for scoped permissions', () => {
  const template = Template.fromStack(new FrontendStack(new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }));
  template.hasResourceProperties('AWS::S3::Bucket', { BucketName: 'auctionpro-bidder-preview-123456789012-ca-central-1' });
});

test('distribution uses the separately managed origin access control', () => {
  const template = Template.fromStack(new FrontendStack(new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }));
  template.hasParameter('OriginAccessControlId', Match.objectLike({ Type: 'String' }));
  assert.equal(template.toJSON().Parameters.OriginAccessControlId.Default, undefined);
  template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 0);
  template.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({
    Origins: Match.arrayWith([Match.objectLike({ OriginAccessControlId: { Ref: 'OriginAccessControlId' } })])
  }) });
});

test('separate origin access control is importable and retained with S3 request signing', () => {
  const template = Template.fromStack(new OriginAccessControlStack(new App(), 'PreviewOriginAccess', { env: { account: '123456789012', region: 'ca-central-1' } }));
  template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
  template.hasResourceProperties('AWS::CloudFront::OriginAccessControl', { OriginAccessControlConfig: {
    Name: 'auctionpro-bidder-preview-123456789012-ca-central-1',
    OriginAccessControlOriginType: 's3', SigningBehavior: 'always', SigningProtocol: 'sigv4'
  } });
  const resources = template.toJSON().Resources as Record<string, { Type: string; DeletionPolicy?: string; UpdateReplacePolicy?: string }>;
  const oac = Object.values(resources).find(resource => resource.Type === 'AWS::CloudFront::OriginAccessControl')!;
  assert.equal(oac.DeletionPolicy, 'Retain');
  assert.equal(oac.UpdateReplacePolicy, 'Retain');
  assert.equal(Object.keys(resources).length, 1);
  assert.equal(template.toJSON().Parameters?.BootstrapVersion, undefined);
  assert.equal(template.toJSON().Outputs, undefined);
});

test('hashed assets have a separate cache behavior while the entry remains uncached', () => {
  const template = Template.fromStack(new FrontendStack(new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }));
  template.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({
    DefaultCacheBehavior: Match.objectLike({ CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad' }),
    CacheBehaviors: Match.arrayWith([Match.objectLike({ PathPattern: 'assets/*', CachePolicyId: '658327ea-f89d-4fab-a63d-7e88639e58f6' })])
  }) });
});

test('publisher role trusts only the integration environment and its preview resources', () => {
  const template = Template.fromStack(new FrontendStack(new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }));
  template.hasResourceProperties('AWS::IAM::Role', { AssumeRolePolicyDocument: { Statement: Match.arrayWith([Match.objectLike({
    Action: 'sts:AssumeRoleWithWebIdentity',
    Condition: { StringEquals: {
      'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
      'token.actions.githubusercontent.com:sub': 'repo:amir-candido/auction-pro-si:environment:integration'
    } }
  })]) } });
  template.hasResourceProperties('AWS::IAM::Policy', { PolicyDocument: { Statement: Match.arrayWith([
    Match.objectLike({ Action: ['s3:GetObject', 's3:PutObject'], Resource: Match.arrayWith([Match.objectLike({ 'Fn::Join': Match.anyValue() })]) }),
    Match.objectLike({ Action: ['cloudfront:GetDistribution', 'cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'], Resource: Match.anyValue() })
  ]) } });
  const policies = Object.values(template.findResources('AWS::IAM::Policy')) as Array<{ Properties: { PolicyDocument: { Statement: Array<{ Action: string[]; Resource: unknown }> } } }>;
  const statements = policies.flatMap(policy => policy.Properties.PolicyDocument.Statement);
  const s3 = statements.find(statement => statement.Action.includes('s3:PutObject'))!;
  const s3Resources = JSON.stringify(s3.Resource);
  assert.match(s3Resources, /assets\/\*/);
  assert.match(s3Resources, /index\.html/);
  assert.match(s3Resources, /version\.json/);
  assert.doesNotMatch(s3Resources, /\"Resource\":\"\*\"/);
  assert.equal((s3.Resource as unknown[]).length, 3);
  const lock = statements.find(statement => statement.Action.includes('s3:DeleteObject'))!;
  assert.deepEqual(lock.Action, ['s3:PutObject', 's3:DeleteObject', 's3:GetObject']);
  assert.match(JSON.stringify(lock.Resource), /control\/publish\.lock/);
  assert.doesNotMatch(JSON.stringify(lock.Resource), /assets|index\.html|version\.json/);
  const cloudfront = statements.find(statement => statement.Action.includes('cloudfront:CreateInvalidation'))!;
  assert.notEqual(cloudfront.Resource, '*');
});

test('publisher role requires a separately managed permissions boundary', () => {
  const template = Template.fromStack(new FrontendStack(new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }));
  template.hasParameter('PublisherBoundaryArn', Match.objectLike({ Type: 'String' }));
  const parameters = template.toJSON().Parameters;
  assert.equal(parameters.PublisherBoundaryArn.Default, undefined);
  template.hasResourceProperties('AWS::IAM::Role', { PermissionsBoundary: { Ref: 'PublisherBoundaryArn' } });
});

test('publisher role occupies a preview-specific IAM path', () => {
  const template = Template.fromStack(new FrontendStack(new App(), 'Preview', { env: { account: '123456789012', region: 'ca-central-1' } }));
  template.hasResourceProperties('AWS::IAM::Role', { Path: '/auctionpro/bidder-preview/' });
});
