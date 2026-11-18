// @ts-check
/** @type {import('@docusaurus/types').Config} */
const config = {
  title: 'Understanding AuctionPro',
  tagline: 'A developer’s guide to the auction system',
  url: 'https://example.invalid',
  baseUrl: '/',
  onBrokenLinks: 'throw',
  markdown: { hooks: { onBrokenMarkdownLinks: 'throw' } },
  presets: [
    ['classic', {
      docs: { routeBasePath: '/', sidebarPath: require.resolve('./sidebars.js') },
      blog: false,
      theme: { customCss: require.resolve('./src/css/custom.css') },
    }],
  ],
  themeConfig: {
    colorMode: { defaultMode: 'dark', respectPrefersColorScheme: true, disableSwitch: false },
    navbar: { title: 'Understanding AuctionPro' },
    footer: { style: 'dark', copyright: 'AuctionPro developer learning guide' },
  },
};
module.exports = config;
