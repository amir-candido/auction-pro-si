import { useEffect, useState } from 'react';
import {
  Button,
  Container,
  ContentLayout,
  FormField,
  Header,
  Input,
  SpaceBetween,
  Textarea,
} from '@cloudscape-design/components';
import { Notification as Alert } from './notification.tsx';
import { StaffFooter, StaffLayout, type View } from './staff-layout.tsx';
import type { StaffRequest } from './staff-session.ts';
import { useNavigationGuard } from './use-navigation-guard.ts';

type Details = {
  name: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  mailingAddress: string | null;
  notes: string | null;
};
type Seller = Details & { id: string };
const empty: Details = {
  name: '',
  contactPerson: null,
  email: null,
  phone: null,
  mailingAddress: null,
  notes: null,
};

export function Sellers({
  request,
  businessName,
  onNavigate,
}: {
  request: StaffRequest;
  businessName: string;
  onNavigate: (view: View) => void;
}) {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [form, setForm] = useState<Details>();
  const [id, setId] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useNavigationGuard(dirty, busy);
  async function load() {
    const response = await request('/staff/sellers');
    if (!response.ok) throw new Error('Could not load sellers.');
    setSellers((await response.json()) as Seller[]);
  }
  useEffect(() => {
    void load().catch(() => setError('Could not load sellers.'));
  }, []);
  async function save() {
    if (!form || !form.name.trim() || busy) {
      setError('Enter a seller name.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await request(id ? `/staff/sellers/${id}` : '/staff/sellers', {
        method: id ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!response.ok) throw new Error('Could not save seller.');
      setDirty(false);
      setForm(undefined);
      setId(undefined);
      setMessage('Seller saved.');
      try {
        await load();
      } catch {
        setError('Seller saved, but the list could not be refreshed.');
      }
    } catch {
      setError('Could not save seller.');
    } finally {
      setBusy(false);
    }
  }
  function change(key: keyof Details, value: string) {
    if (form) {
      setForm({ ...form, [key]: key === 'name' ? value : value || null });
      setDirty(true);
    }
  }
  return (
    <StaffLayout view="sellers" businessName={businessName} onNavigate={onNavigate}>
      <ContentLayout header={<Header variant="h1">Sellers</Header>}>
        <SpaceBetween size="l">
          {error && <Alert type="error">{error}</Alert>}
          {message && <Alert type="success">{message}</Alert>}
          {!form ? (
            <Container
              header={
                <Header
                  actions={
                    <Button
                      onClick={() => {
                        setForm(empty);
                        setId(undefined);
                      }}
                    >
                      Create seller
                    </Button>
                  }
                >
                  Seller records
                </Header>
              }
            >
              <SpaceBetween size="s">
                {sellers.map((seller) => (
                  <div key={seller.id}>
                    <Button
                      variant="link"
                      onClick={() => {
                        const { id: selected, ...details } = seller;
                        setId(selected);
                        setForm(details);
                        setDirty(false);
                      }}
                    >
                      {seller.name}
                    </Button>
                  </div>
                ))}
              </SpaceBetween>
            </Container>
          ) : (
            <Container header={<Header>{id ? 'Edit seller' : 'Create seller'}</Header>}>
              <SpaceBetween size="m">
                {(
                  [
                    ['name', 'Seller name'],
                    ['contactPerson', 'Contact person'],
                    ['email', 'Email'],
                    ['phone', 'Phone'],
                    ['mailingAddress', 'Mailing address'],
                    ['notes', 'Internal notes'],
                  ] as const
                ).map(([key, label]) => (
                  <FormField
                    key={key}
                    label={label}
                    constraintText={key === 'name' ? 'Required' : undefined}
                  >
                    {key === 'mailingAddress' || key === 'notes' ? (
                      <Textarea
                        value={form[key] ?? ''}
                        onChange={({ detail }) => change(key, detail.value)}
                      />
                    ) : (
                      <Input
                        value={form[key] ?? ''}
                        onChange={({ detail }) => change(key, detail.value)}
                      />
                    )}
                  </FormField>
                ))}
                <SpaceBetween direction="horizontal" size="s">
                  <Button variant="primary" loading={busy} onClick={() => void save()}>
                    Save seller
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (!dirty || window.confirm('Discard your unsaved changes?')) {
                        setForm(undefined);
                        setDirty(false);
                      }
                    }}
                  >
                    Cancel
                  </Button>
                </SpaceBetween>
              </SpaceBetween>
            </Container>
          )}
          <StaffFooter onNavigate={onNavigate} />
        </SpaceBetween>
      </ContentLayout>
    </StaffLayout>
  );
}
