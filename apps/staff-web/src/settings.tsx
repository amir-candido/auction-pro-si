import { Notification as Alert } from './notification.tsx';
import { useEffect, useState } from 'react';
import {
  Button,
  ColumnLayout,
  Container,
  ContentLayout,
  FormField,
  Header,
  Input,
  Select,
  SpaceBetween,
  Tabs,
  Textarea,
} from '@cloudscape-design/components';
import type { StaffRequest } from './staff-session.ts';
import { StaffFooter, StaffLayout } from './staff-layout.tsx';
import { useNavigationGuard } from './use-navigation-guard.ts';

type SettingsData = {
  businessName: string;
  tagline: string;
  legalName: string;
  email: string;
  phone: string;
  website: string;
  address: string;
  pickup: string;
  timezone: string;
  currency: string;
  defaultBuyerPremiumPercent: string;
  defaultTerms: string;
  defaultDepositRequired: string;
  defaultDepositAmountCents: string;
  defaultBidIncrementCents: string;
  defaultSoftCloseWindowSeconds: string;
  defaultSoftCloseDurationSeconds: string;
  defaultSoftCloseCap: string;
  defaultCollectionLocation: string;
  registrationInstructions: string;
  siteHeaderColor: string;
  siteAccentColor: string;
  siteBackgroundColor: string;
  siteAnnouncement: string;
  catalogueSort: string;
  homeHeading: string;
  homeIntro: string;
  heroImage: string;
  heroAlt: string;
  about: string;
  footerMessage: string;
  helpUrl: string;
  termsUrl: string;
  privacyUrl: string;
  instagramUrl: string;
  facebookUrl: string;
};

export function Settings({
  request,
  onBack,
  onSellers,
  businessName,
  onBusinessName,
}: {
  request: StaffRequest;
  onBack: () => void;
  onSellers: () => void;
  businessName: string;
  onBusinessName: (name: string) => void;
}) {
  const [saved, setSaved] = useState<SettingsData>();
  const [values, setValues] = useState<SettingsData>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  useEffect(() => {
    void request('/staff/settings')
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = (await response.json()) as SettingsData;
        setSaved(data);
        setValues(data);
        onBusinessName(data.businessName);
      })
      .catch(() => setError('Settings could not be loaded.'));
  }, [request, onBusinessName]);
  const dirty = JSON.stringify(saved) !== JSON.stringify(values);
  useNavigationGuard(dirty, busy);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const update = (key: keyof SettingsData, value: string) => {
    setValues((current) => current && { ...current, [key]: value });
    setNotice('');
  };
  async function save() {
    if (!values || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await request('/staff/settings', {
        method: 'PUT',
        body: JSON.stringify(values),
      });
      if (!response.ok) {
        if (response.status === 400) {
          const body: unknown = await response.json();
          if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string')
            throw new Error(body.error);
        }
        throw new Error('Settings could not be saved.');
      }
      const data = (await response.json()) as SettingsData;
      setSaved(data);
      setValues(data);
      onBusinessName(data.businessName);
      setNotice('Settings saved.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const input = (key: keyof SettingsData, label: string, description: string) => (
    <FormField label={label} description={description}>
      <Input
        disabled={busy}
        value={values?.[key] ?? ''}
        onChange={({ detail }) => update(key, detail.value)}
      />
    </FormField>
  );
  return (
    <StaffLayout
      view="settings"
      businessName={businessName}
      onNavigate={(view) => {
        if (view === 'auctions') onBack();
        if (view === 'sellers') onSellers();
      }}
    >
      <ContentLayout header={<Header variant="h1">Settings</Header>}>
        <SpaceBetween size="l">
          <Button disabled={busy} onClick={onBack}>
            Back to auctions
          </Button>
          {error && (
            <Alert type="error" onDismiss={() => setError('')}>
              {error}
            </Alert>
          )}
          {notice && (
            <Alert type="success" onDismiss={() => setNotice('')}>
              {notice}
            </Alert>
          )}
          {values && (
            <SpaceBetween size="l">
              <Tabs
                tabs={[
                  {
                    id: 'business',
                    label: 'Business',
                    content: (
                      <SpaceBetween size="l">
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Identify your auction business to bidders."
                            >
                              Business identity
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            {input(
                              'businessName',
                              'Auctioneer name',
                              'Required name of your auction business.',
                            )}
                            {input(
                              'tagline',
                              'Tagline',
                              'Optional short description of your business.',
                            )}
                            {input(
                              'legalName',
                              'Legal business name',
                              'Optional; use when different from your public name.',
                            )}
                          </SpaceBetween>
                        </Container>
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Contact information and location for bidders."
                            >
                              Contact and location
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            <ColumnLayout columns={2}>
                              {input(
                                'email',
                                'Public email',
                                'Optional contact email for bidders.',
                              )}
                              {input(
                                'phone',
                                'Public phone',
                                'Optional contact phone number for bidders.',
                              )}
                            </ColumnLayout>
                            {input('website', 'Website', 'Optional; include https:// or http://.')}
                            <FormField
                              label="Business address"
                              description="Optional address for your auction business."
                            >
                              <Textarea
                                disabled={busy}
                                value={values.address}
                                onChange={({ detail }) => update('address', detail.value)}
                              />
                            </FormField>
                            <FormField
                              label="Default pickup instructions"
                              description="Optional recurring pickup arrangements; auction-specific instructions can differ."
                            >
                              <Textarea
                                disabled={busy}
                                value={values.pickup}
                                onChange={({ detail }) => update('pickup', detail.value)}
                              />
                            </FormField>
                          </SpaceBetween>
                        </Container>
                        <Container header={<Header variant="h2">Regional defaults</Header>}>
                          <SpaceBetween size="l">
                            <FormField
                              label="Time zone"
                              description="Choose the time zone used by your auction business."
                            >
                              <Select
                                disabled={busy}
                                filteringType="auto"
                                filteringPlaceholder="Search time zones"
                                selectedOption={{ label: values.timezone, value: values.timezone }}
                                options={Array.from(
                                  new Set([
                                    'UTC',
                                    ...Intl.supportedValuesOf('timeZone'),
                                    values.timezone,
                                  ]),
                                )
                                  .sort()
                                  .map((zone) => ({ label: zone, value: zone }))}
                                onChange={({ detail }) =>
                                  update('timezone', detail.selectedOption.value || '')
                                }
                              />
                            </FormField>
                            <FormField
                              label="Currency"
                              description="New auctions use this currency. Changing it clears the deposit amount and bid increment defaults; existing auctions keep their currency."
                            >
                              <Select
                                disabled={busy}
                                filteringType="auto"
                                filteringPlaceholder="Search currencies"
                                selectedOption={{ label: values.currency, value: values.currency }}
                                options={Intl.supportedValuesOf('currency')
                                  .filter(
                                    (currency) =>
                                      new Intl.NumberFormat('en', {
                                        style: 'currency',
                                        currency,
                                      }).resolvedOptions().maximumFractionDigits === 2,
                                  )
                                  .map((currency) => ({ label: currency, value: currency }))}
                                onChange={({ detail }) => {
                                  const currency = detail.selectedOption.value ?? '';
                                  setValues(
                                    (current) =>
                                      current &&
                                      (currency === current.currency
                                        ? current
                                        : {
                                            ...current,
                                            currency,
                                            defaultDepositRequired:
                                              current.defaultDepositRequired === 'yes'
                                                ? ''
                                                : current.defaultDepositRequired,
                                            defaultDepositAmountCents: '',
                                            defaultBidIncrementCents: '',
                                          }),
                                  );
                                  setNotice('');
                                }}
                              />
                            </FormField>
                          </SpaceBetween>
                        </Container>
                      </SpaceBetween>
                    ),
                  },
                  {
                    id: 'auction',
                    label: 'Auctions',
                    content: (
                      <SpaceBetween size="l">
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Saved for future use when setting up auctions and lots."
                            >
                              Auction defaults
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            {input(
                              'defaultBuyerPremiumPercent',
                              'Buyer’s premium (%)',
                              'Optional percentage from 0 to 100; leave blank for no default.',
                            )}
                            <FormField
                              label="Auction terms"
                              description="Optional default terms for auctions."
                            >
                              <Textarea
                                disabled={busy}
                                value={values.defaultTerms}
                                onChange={({ detail }) => update('defaultTerms', detail.value)}
                              />
                            </FormField>
                            <FormField
                              label="Deposit requirement"
                              description="Choose whether a deposit is required by default, or leave it unconfigured."
                            >
                              <Select
                                disabled={busy}
                                selectedOption={
                                  [
                                    { label: 'No default', value: '' },
                                    { label: 'Required', value: 'yes' },
                                    { label: 'Not required', value: 'no' },
                                  ].find(
                                    (option) => option.value === values.defaultDepositRequired,
                                  ) ?? null
                                }
                                options={[
                                  { label: 'No default', value: '' },
                                  { label: 'Required', value: 'yes' },
                                  { label: 'Not required', value: 'no' },
                                ]}
                                onChange={({ detail }) => {
                                  const value = detail.selectedOption.value ?? '';
                                  setValues(
                                    (current) =>
                                      current && {
                                        ...current,
                                        defaultDepositRequired: value,
                                        defaultDepositAmountCents:
                                          value === 'yes' ? current.defaultDepositAmountCents : '',
                                      },
                                  );
                                  setNotice('');
                                }}
                              />
                            </FormField>
                            {values.defaultDepositRequired === 'yes' &&
                              input(
                                'defaultDepositAmountCents',
                                'Deposit amount (cents)',
                                'Enter a positive whole number of cents when a deposit is required.',
                              )}
                            {input(
                              'defaultBidIncrementCents',
                              'Bid increment (cents)',
                              'Optional positive whole number of cents; leave blank for no default.',
                            )}
                            {input(
                              'defaultCollectionLocation',
                              'Collection location',
                              'Optional default location for collecting purchases.',
                            )}
                          </SpaceBetween>
                        </Container>
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Leave blank for no default. Duration must be at least the trigger window."
                            >
                              Soft-close defaults
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            {input(
                              'defaultSoftCloseWindowSeconds',
                              'Trigger window (seconds)',
                              'Time before closing when an accepted bid can trigger an extension.',
                            )}
                            {input(
                              'defaultSoftCloseDurationSeconds',
                              'Extension duration (seconds)',
                              'Extension period after a qualifying bid; must be at least the trigger window.',
                            )}
                            {input(
                              'defaultSoftCloseCap',
                              'Extension cap (optional)',
                              'Maximum number of extensions; leave blank for unlimited.',
                            )}
                          </SpaceBetween>
                        </Container>
                      </SpaceBetween>
                    ),
                  },
                  {
                    id: 'bidder-site',
                    label: 'Bidder Website',
                    content: (
                      <SpaceBetween size="l">
                        <Alert type="info">
                          These settings are saved for the future bidder website and do not change
                          it yet.
                        </Alert>
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Choose colors for the public bidder website."
                            >
                              Colors
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            <ColumnLayout columns={3}>
                              {(
                                [
                                  ['siteHeaderColor', 'Header'],
                                  ['siteAccentColor', 'Buttons'],
                                  ['siteBackgroundColor', 'Page background'],
                                ] as const
                              ).map(([key, label]) => (
                                <FormField
                                  key={key}
                                  label={label}
                                  description="Six-digit hex color, for example #34473a."
                                  errorText={
                                    !/^#[0-9a-f]{6}$/i.test(values[key])
                                      ? 'Enter a color in the format #RRGGBB.'
                                      : undefined
                                  }
                                >
                                  <SpaceBetween direction="horizontal" size="xs">
                                    <input
                                      type="color"
                                      aria-label={`${label} color picker`}
                                      disabled={busy}
                                      value={
                                        /^#[0-9a-f]{6}$/i.test(values[key])
                                          ? values[key]
                                          : '#000000'
                                      }
                                      onChange={(event) => update(key, event.target.value)}
                                    />
                                    <Input
                                      ariaLabel={`${label} hex color`}
                                      disabled={busy}
                                      value={values[key]}
                                      onChange={({ detail }) => update(key, detail.value)}
                                    />
                                  </SpaceBetween>
                                </FormField>
                              ))}
                            </ColumnLayout>
                            {[
                              values.siteHeaderColor,
                              values.siteAccentColor,
                              values.siteBackgroundColor,
                            ].every((color) => /^#[0-9a-f]{6}$/i.test(color)) && (
                              <div
                                style={{
                                  background: values.siteBackgroundColor,
                                  color: contrastColor(values.siteBackgroundColor),
                                  padding: 16,
                                }}
                              >
                                <div
                                  style={{
                                    background: values.siteHeaderColor,
                                    color: contrastColor(values.siteHeaderColor),
                                    padding: 12,
                                  }}
                                >
                                  {values.businessName || 'Auction house'} · Auctions · About ·
                                  Contact
                                </div>
                                <p>
                                  <strong>Discover our auctions</strong>
                                </p>
                                <p>Preview of your bidder website colors.</p>
                                <span
                                  style={{
                                    background: values.siteAccentColor,
                                    color: contrastColor(values.siteAccentColor),
                                    padding: 8,
                                  }}
                                >
                                  View lots
                                </span>
                              </div>
                            )}
                            <Button
                              disabled={busy}
                              onClick={() =>
                                setValues(
                                  (current) =>
                                    current && {
                                      ...current,
                                      siteHeaderColor: '#34473a',
                                      siteAccentColor: '#a65d40',
                                      siteBackgroundColor: '#fafaf6',
                                    },
                                )
                              }
                            >
                              Reset colors
                            </Button>
                          </SpaceBetween>
                        </Container>
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Set the first impression and default lot order."
                            >
                              Browsing
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            {input(
                              'siteAnnouncement',
                              'Announcement',
                              'Optional short message for visitors.',
                            )}
                            <FormField label="Default lot order">
                              <Select
                                disabled={busy}
                                selectedOption={
                                  [
                                    { label: 'Lot number', value: 'lot_number' },
                                    { label: 'Closing soonest', value: 'closing' },
                                    { label: 'Title', value: 'title' },
                                  ].find((option) => option.value === values.catalogueSort) ?? null
                                }
                                options={[
                                  { label: 'Lot number', value: 'lot_number' },
                                  { label: 'Closing soonest', value: 'closing' },
                                  { label: 'Title', value: 'title' },
                                ]}
                                onChange={({ detail }) =>
                                  update(
                                    'catalogueSort',
                                    detail.selectedOption.value ?? 'lot_number',
                                  )
                                }
                              />
                            </FormField>
                          </SpaceBetween>
                        </Container>
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Content for the auction catalogue home page."
                            >
                              Home page
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            {input(
                              'homeHeading',
                              'Home page heading',
                              'Leave blank to use the featured auction title.',
                            )}
                            <FormField
                              label="Introduction"
                              description="Leave blank to use the featured auction description."
                            >
                              <Textarea
                                disabled={busy}
                                value={values.homeIntro}
                                onChange={({ detail }) => update('homeIntro', detail.value)}
                              />
                            </FormField>
                            <FormField
                              label="Home page image"
                              description="PNG, JPEG or WebP, up to 2 MiB."
                              errorText={imageError}
                            >
                              <input
                                type="file"
                                disabled={busy}
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = '';
                                  if (!file) return;
                                  if (
                                    !['image/png', 'image/jpeg', 'image/webp'].includes(
                                      file.type,
                                    ) ||
                                    file.size > 2 * 1024 * 1024
                                  ) {
                                    setImageError('Choose a PNG, JPEG or WebP image up to 2 MiB.');
                                    return;
                                  }
                                  setImageError('');
                                  const reader = new FileReader();
                                  reader.onload = () => {
                                    if (typeof reader.result === 'string')
                                      update('heroImage', reader.result);
                                  };
                                  reader.onerror = () =>
                                    setImageError('The image could not be read.');
                                  reader.readAsDataURL(file);
                                }}
                              />
                            </FormField>
                            {values.heroImage && (
                              <SpaceBetween size="s">
                                <img
                                  src={values.heroImage}
                                  alt={values.heroAlt || 'Selected home page image'}
                                  style={{ maxWidth: '100%', maxHeight: 240 }}
                                />
                                <FormField
                                  label="Image description"
                                  description="Describe the image for people who cannot see it."
                                  errorText={
                                    !values.heroAlt.trim()
                                      ? 'Enter an image description.'
                                      : undefined
                                  }
                                >
                                  <Input
                                    disabled={busy}
                                    value={values.heroAlt}
                                    onChange={({ detail }) => update('heroAlt', detail.value)}
                                  />
                                </FormField>
                                <Button
                                  disabled={busy}
                                  onClick={() => {
                                    setValues(
                                      (current) =>
                                        current && { ...current, heroImage: '', heroAlt: '' },
                                    );
                                    setImageError('');
                                  }}
                                >
                                  Remove image
                                </Button>
                              </SpaceBetween>
                            )}
                          </SpaceBetween>
                        </Container>
                        <Container
                          header={
                            <Header
                              variant="h2"
                              description="Introduce your business and provide useful links to bidders."
                            >
                              About and footer
                            </Header>
                          }
                        >
                          <SpaceBetween size="l">
                            <FormField label="About your auction house">
                              <Textarea
                                disabled={busy}
                                value={values.about}
                                onChange={({ detail }) => update('about', detail.value)}
                              />
                            </FormField>
                            <FormField label="Footer message">
                              <Textarea
                                disabled={busy}
                                value={values.footerMessage}
                                onChange={({ detail }) => update('footerMessage', detail.value)}
                              />
                            </FormField>
                            {(
                              [
                                ['helpUrl', 'Bidding help URL'],
                                ['termsUrl', 'Terms of service URL'],
                                ['privacyUrl', 'Privacy policy URL'],
                                ['instagramUrl', 'Instagram URL'],
                                ['facebookUrl', 'Facebook URL'],
                              ] as const
                            ).map(([key, label]) => (
                              <span key={key}>
                                {input(key, label, 'Optional. Include https:// or http://.')}
                              </span>
                            ))}
                          </SpaceBetween>
                        </Container>
                      </SpaceBetween>
                    ),
                  },
                  {
                    id: 'bidder-registrations',
                    label: 'Bidder Registrations',
                    content: (
                      <Container
                        header={<Header variant="h2">Bidder registration instructions</Header>}
                      >
                        <FormField
                          label="Standard instructions"
                          description="Optional instructions for bidders. These are saved for a future registration workflow."
                        >
                          <Textarea
                            disabled={busy}
                            value={values.registrationInstructions}
                            onChange={({ detail }) =>
                              update('registrationInstructions', detail.value)
                            }
                          />
                        </FormField>
                      </Container>
                    ),
                  },
                ]}
              />
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="primary" disabled={busy} onClick={() => void save()}>
                  Save settings
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setValues(saved);
                    setNotice('Changes discarded.');
                    setError('');
                  }}
                >
                  Discard changes
                </Button>
              </SpaceBetween>
            </SpaceBetween>
          )}
        </SpaceBetween>
        <StaffFooter
          onNavigate={(view) => {
            if (view === 'auctions') onBack();
            if (view === 'sellers') onSellers();
          }}
        />
      </ContentLayout>
    </StaffLayout>
  );
}

function contrastColor(hex: string): string {
  const rgb = [1, 3, 5]
    .map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}
