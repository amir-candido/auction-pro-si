if (window.location.pathname === '/publication' || window.location.pathname.startsWith('/staff/') || (window.location.pathname === '/' && import.meta.env.VITE_STAFF_PUBLICATION_LIVE === 'true')) {
  void import('./staff-entry.tsx');
} else {
  void import('./prototype.tsx');
}
