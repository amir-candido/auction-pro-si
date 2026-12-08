import { useEffect, useState } from 'react';
import { Alert, Button, Container, SpaceBetween } from '@cloudscape-design/components';
import { createStaffSession } from './staff-session.ts';
import { Publication } from './publication.tsx';

const session = createStaffSession({
  domain: import.meta.env.VITE_STAFF_AUTH_DOMAIN as string | undefined,
  clientId: import.meta.env.VITE_STAFF_CLIENT_ID as string | undefined,
  redirect: `${location.origin}/publication`,
  storage: sessionStorage,
  search: () => location.search,
  cleanUrl: () => history.replaceState(null, '', '/publication'),
  navigate: (url) => location.assign(url),
  fetch: (...args) => fetch(...args),
  crypto,
});

export function StaffApp() {
  const [status, setStatus] = useState<'starting' | 'signed-out' | 'signed-in'>('starting');
  const [error, setError] = useState('');
  useEffect(() => {
    session.onExpired(() => {
      setError('Your session expired. Please sign in again.');
      setStatus('signed-out');
    });
    void session
      .finishSignIn()
      .then((signedIn) => setStatus(signedIn ? 'signed-in' : 'signed-out'))
      .catch((e: Error) => {
        setError(e.message);
        setStatus('signed-out');
      });
    return () => session.onExpired(() => {});
  }, []);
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
  return (
    <Publication
      request={session.request}
      signOut={() => {
        setStatus('signed-out');
        session.signOut();
      }}
    />
  );
}
