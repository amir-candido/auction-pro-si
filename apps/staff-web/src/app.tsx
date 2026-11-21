import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  AppLayout,
  BreadcrumbGroup,
  Button,
  Container,
  ContentLayout,
  Header,
  Select,
  SideNavigation,
  SpaceBetween,
  Spinner,
  StatusIndicator,
} from '@cloudscape-design/components';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { createStaffApiClient, safeApiErrorMessage, type StaffApiClient } from './api-client.ts';
import { SettlementPage } from './settlement.tsx';
import { AuctionsPage } from './auctions.tsx';
import {
  environmentLabel,
  navigationItems,
  restoreAuthorizedTenant,
  selectedTenantStorageKey,
  selectAuthorizedTenant,
  type StaffMeResponse,
  type StaffShellConfig,
  type StaffTenant,
  type StaffTenantsResponse,
  type StaffUser,
} from './shell.ts';

interface AppProps {
  config: StaffShellConfig;
}

type AuthState =
  | { status: 'signed-out' }
  | { status: 'loading' }
  | { error: string; status: 'error' }
  | { status: 'authenticated'; token: string; user: StaffUser };

export function StaffApp({ config }: AppProps) {
  const [auth, setAuth] = useState<AuthState>({ status: 'signed-out' });

  if (auth.status !== 'authenticated') {
    return <AuthBoundary config={config} state={auth} onStateChange={setAuth} />;
  }

  return (
    <TenantBoundary
      config={config}
      auth={auth}
      onSignOut={() => setAuth({ status: 'signed-out' })}
    />
  );
}

function AuthBoundary({
  config,
  state,
  onStateChange,
}: {
  config: StaffShellConfig;
  state: AuthState;
  onStateChange: (state: AuthState) => void;
}) {
  const [token, setToken] = useState('');

  async function signIn() {
    if (!token.trim()) return;
    onStateChange({ status: 'loading' });
    try {
      const api = createStaffApiClient(config.apiBaseUrl, token);
      const response = await api.get<StaffMeResponse>('/staff/me');
      onStateChange({ status: 'authenticated', token, user: response.user });
    } catch (error) {
      onStateChange({ error: safeApiErrorMessage(error), status: 'error' });
    }
  }

  return (
    <ContentLayout header={<Header variant="h1">AuctionPro Staff</Header>}>
      <Container header={<Header variant="h2">Sign in</Header>}>
        <SpaceBetween size="l">
          <p>Sign in with the staff identity provider to access authorized tenant operations.</p>
          {config.hostedUiLoginUrl ? (
            <Button href={config.hostedUiLoginUrl}>Sign in with Cognito</Button>
          ) : null}
          {config.localSynthetic ? (
            <label>
              Local synthetic staff bearer token
              <input
                aria-label="Local synthetic staff bearer token"
                autoComplete="off"
                onChange={(event) => setToken(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void signIn();
                }}
                type="password"
                value={token}
              />
            </label>
          ) : null}
          {config.localSynthetic ? (
            <Button onClick={() => void signIn()}>Load synthetic staff user</Button>
          ) : null}
          {state.status === 'loading' ? <LoadingState label="Loading staff profile" /> : null}
          {state.status === 'error' ? <Alert type="error">{state.error}</Alert> : null}
        </SpaceBetween>
      </Container>
    </ContentLayout>
  );
}

function TenantBoundary({
  config,
  auth,
  onSignOut,
}: {
  config: StaffShellConfig;
  auth: Extract<AuthState, { status: 'authenticated' }>;
  onSignOut: () => void;
}) {
  const [tenants, setTenants] = useState<StaffTenant[]>([]);
  const [selectedTenant, setSelectedTenant] = useState<StaffTenant>();
  const [state, setState] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');
  const [error, setError] = useState('');
  const api = useMemo(() => createStaffApiClient(config.apiBaseUrl, auth.token), [config.apiBaseUrl, auth.token]);

  useEffect(() => {
    let active = true;
    const api = createStaffApiClient(config.apiBaseUrl, auth.token);
    void api
      .get<StaffTenantsResponse>('/staff/tenants')
      .then((response) => {
        if (!active) return;
        setTenants(response.tenants);
        const stored = window.localStorage.getItem(selectedTenantStorageKey(config, auth.user.id));
        const restored = restoreAuthorizedTenant(response.tenants, stored);
        setSelectedTenant(restored || response.tenants[0]);
        setState(response.tenants.length ? 'ready' : 'empty');
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setError(safeApiErrorMessage(requestError));
        setState('error');
      });
    return () => {
      active = false;
    };
  }, [auth.token, auth.user.id, config]);

  function changeTenant(tenantId: string) {
    const next = selectAuthorizedTenant(tenants, tenantId);
    if (!next) return;
    setSelectedTenant(next);
    window.localStorage.setItem(selectedTenantStorageKey(config, auth.user.id), next.tenantId);
  }

  if (state === 'loading') return <LoadingState label="Loading authorized tenants" />;
  if (state === 'error') return <BoundaryError message={error} onSignOut={onSignOut} />;
  if (state === 'empty')
    return (
      <BoundaryError message="No active tenant membership is available." onSignOut={onSignOut} />
    );

  return (
    <StaffShell
      api={api}
      config={config}
      onSignOut={onSignOut}
      selectedTenant={selectedTenant}
      tenants={tenants}
      user={auth.user}
      onTenantChange={changeTenant}
    />
  );
}

function StaffShell({
  api,
  config,
  onSignOut,
  selectedTenant,
  tenants,
  user,
  onTenantChange,
}: {
  api: StaffApiClient;
  config: StaffShellConfig;
  onSignOut: () => void;
  selectedTenant?: StaffTenant;
  tenants: StaffTenant[];
  user: StaffUser;
  onTenantChange: (tenantId: string) => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [navigationOpen, setNavigationOpen] = useState(true);
  const tenantOptions = useMemo(
    () =>
      tenants.map((tenant) => ({
        label: `${tenant.companyName} (${tenant.role})`,
        value: tenant.tenantId,
      })),
    [tenants],
  );

  return (
    <>
      <header id="staff-header" className="staff-header">
        <Header
          actions={
            <SpaceBetween direction="horizontal" size="s">
              <StatusIndicator type="info">{environmentLabel(config.appEnv)}</StatusIndicator>
              <Button onClick={onSignOut}>{user.firstName || user.email}</Button>
            </SpaceBetween>
          }
          variant="h1"
        >
          AuctionPro Staff
        </Header>
      </header>
      <AppLayout
        breadcrumbs={
          <BreadcrumbGroup
            items={[
              { text: 'Staff', href: '/' },
              { text: pageTitle(location.pathname), href: location.pathname },
            ]}
          />
        }
        content={
          <ContentLayout>
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Selected tenant</Header>}>
                <Select
                  ariaLabel="Selected tenant"
                  onChange={({ detail }) => onTenantChange(detail.selectedOption.value || '')}
                  options={tenantOptions}
                  selectedOption={
                    tenantOptions.find((option) => option.value === selectedTenant?.tenantId) ||
                    null
                  }
                  selectedAriaLabel="Selected tenant"
                />
              </Container>
              <PageContent api={api} selectedTenant={selectedTenant} path={location.pathname} />
            </SpaceBetween>
          </ContentLayout>
        }
        headerSelector="#staff-header"
        navigation={
          <SideNavigation
            activeHref={location.pathname}
            header={{ href: '/', text: 'Operations' }}
            items={navigationItems}
            onFollow={(event) => {
              event.preventDefault();
              navigate(event.detail.href);
            }}
          />
        }
        navigationOpen={navigationOpen}
        onNavigationChange={({ detail }) => setNavigationOpen(detail.open)}
        toolsHide
      />
    </>
  );
}

function PageContent({
  api,
  path,
  selectedTenant,
}: {
  api: StaffApiClient;
  path: string;
  selectedTenant?: StaffTenant;
}) {
  const params = useParams();
  if (!selectedTenant) return <BoundaryError message="Select an authorized tenant to continue." />;
  if (path === '/')
    return (
      <Container header={<Header variant="h1">Overview</Header>}>
        <p>Choose an operation from the navigation.</p>
      </Container>
    );
  if (path === '/settlement') return <SettlementPage api={api} tenant={selectedTenant} />;
  if (path === '/auctions') return <AuctionsPage key={selectedTenant.tenantId} api={api} tenantId={selectedTenant.tenantId} role={selectedTenant.role} />;
  return (
    <Container header={<Header variant="h1">{pageTitle(path)}</Header>}>
      <p>Selected tenant: {selectedTenant.companyName}</p>
      <p>Tenant-scoped page foundation is ready.</p>
      <span
        data-api-boundary={api ? 'ready' : 'missing'}
        data-route-param={params.auctionId || ''}
      />
    </Container>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <Container>
      <SpaceBetween direction="horizontal" size="s">
        <Spinner />
        <span>{label}</span>
      </SpaceBetween>
    </Container>
  );
}

function BoundaryError({ message, onSignOut }: { message: string; onSignOut?: () => void }) {
  return (
    <ContentLayout>
      <Container>
        <SpaceBetween size="m">
          <Alert type="error">{message}</Alert>
          {onSignOut ? <Button onClick={onSignOut}>Sign out</Button> : null}
        </SpaceBetween>
      </Container>
    </ContentLayout>
  );
}

function pageTitle(path: string): string {
  if (path === '/') return 'Overview';
  if (path === '/auctions') return 'Auctions';
  if (path === '/lots') return 'Lots';
  if (path.startsWith('/bidders')) return path.includes('proof') ? 'Proof review' : 'Readiness';
  return path
    .slice(1)
    .split('/')[0]
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
