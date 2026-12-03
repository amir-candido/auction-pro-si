import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { FrontendStack } from '../stack.ts';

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
