import { App } from 'aws-cdk-lib';
import { OriginAccessControlStack } from './stack.ts';

const app = new App();
new OriginAccessControlStack(app, 'AuctionProBidderPreviewOac', { env: { region: 'ca-central-1' } });
app.synth();
