import { App } from 'aws-cdk-lib';
import { FrontendStack } from './stack.ts';

const app = new App();
new FrontendStack(app, 'AuctionProBidderPreview', { env: { region: 'ca-central-1' } }, 'operator');
app.synth();
