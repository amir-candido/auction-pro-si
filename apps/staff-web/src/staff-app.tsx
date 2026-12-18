import { Notification as Alert } from './notification.tsx';
import { useEffect, useState } from 'react';
import { Button, Container, SpaceBetween } from '@cloudscape-design/components';
import { createStaffSession } from './staff-session.ts';
import { Auctions } from './auctions/auctions.tsx';
import { Settings } from './settings.tsx';
import { Sellers } from './sellers.tsx';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';

const session = createStaffSession({
  domain: import.meta.env.VITE_STAFF_AUTH_DOMAIN as string | undefined,
  clientId: import.meta.env.VITE_STAFF_CLIENT_ID as string | undefined,
  origin: location.origin,
  storage: sessionStorage,
  search: () => location.search,
  currentPath: () => location.pathname,
  cleanUrl: (path) => history.replaceState(history.state, '', path ?? '/staff/auctions'),
  navigate: (url) => location.assign(url),
  fetch: (...args) => fetch(...args),
  crypto,
});

export function StaffApp() {
  const [status, setStatus] = useState<'starting' | 'signed-out' | 'signed-in'>('starting');
  const [error, setError] = useState('');
  const [businessName, setBusinessName] = useState('');
  const navigate = useNavigate();
  const route = useLocation();
  useEffect(() => {
    session.onExpired(() => {
      setError('Your session expired. Please sign in again.');
      setStatus('signed-out');
    });
    void session
      .finishSignIn()
      .then((signedIn) => {
        if (signedIn && location.pathname !== route.pathname)
          void navigate(location.pathname, { replace: true });
        setStatus(signedIn ? 'signed-in' : 'signed-out');
      })
      .catch((e: Error) => {
        setError(e.message);
        setStatus('signed-out');
      });
    return () => session.onExpired(() => {});
  }, []);
  useEffect(() => {
    if (status !== 'signed-in' || route.pathname === '/staff/settings') return;
    let current = true;
    void session
      .request('/staff/settings')
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { businessName: string };
        if (current) setBusinessName(data.businessName);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [status, route.pathname]);
  if (status === 'starting') return <Container>Completing sign-in…</Container>;
  if (status === 'signed-out')
    return (
      <Container>
        <SpaceBetween size="m">
          {error && (
            <Alert type="error" dismissible onDismiss={() => setError('')}>
              {error}
            </Alert>
          )}
          <p>Sign in with your staff account to manage auctions.</p>
          <Button
            variant="primary"
            onClick={() => void session.signIn().catch((e: Error) => setError(e.message))}
          >
            Sign in
          </Button>
        </SpaceBetween>
      </Container>
    );
  if (route.pathname === '/staff/auth/callback' || route.pathname === '/')
    return <Navigate to="/staff/auctions" replace />;
  if (route.pathname === '/staff/settings')
    return (
      <Settings
        request={session.request}
        businessName={businessName}
        onBusinessName={setBusinessName}
        onBack={() => void navigate('/staff/auctions')}
        onSellers={() => void navigate('/staff/sellers')}
      />
    );
  if (route.pathname === '/staff/sellers')
    return <Sellers request={session.request} businessName={businessName} onNavigate={(view) => void navigate(`/staff/${view}`)} />;
  return (
    <Auctions
      request={session.request}
      businessName={businessName}
      onSettings={() => void navigate('/staff/settings')}
      onSellers={() => void navigate('/staff/sellers')}
    />
  );
}
