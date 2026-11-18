module.exports = {
  learning: [
    'index',
    'reading-the-guide',
    {
      type: 'category', label: 'Start with the product', collapsed: false,
      items: ['auction-journey', 'repository-tour', 'application-modes'],
    },
    {
      type: 'category', label: 'Follow requests and permissions', collapsed: false,
      items: ['public-catalogue-request', 'identity-requests', 'readiness-and-security'],
    },
    {
      type: 'category', label: 'Database and auction correctness', collapsed: false,
      items: ['database-isolation', 'rls-walkthrough', 'bids-and-closing', 'auction-scenarios', 'transactions-and-tests', 'closing-worker', 'freshness'],
    },
    {
      type: 'category', label: 'Deployment and operations', collapsed: false,
      items: ['deployment-and-failure', 'outbox-and-email', 'recovery', 'operations-investigations'],
    },
    {
      type: 'category', label: 'Practice and reference', collapsed: false,
      items: ['first-investigation', 'local-labs', 'glossary'],
    },
  ],
};
