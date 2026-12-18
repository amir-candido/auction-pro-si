import { useState, type ReactNode } from 'react';
import { AppLayout, Box, Link, SideNavigation, TopNavigation } from '@cloudscape-design/components';
import { applyMode, Mode } from '@cloudscape-design/global-styles';
import './prototype.css';

export type View = 'auctions' | 'sellers' | 'settings';
let currentMode = Mode.Dark;

export function StaffFooter({ onNavigate }: { onNavigate: (view: View) => void }) {
  return (
    <footer className="staff-footer" aria-label="Staff footer">
      <Box color="text-body-secondary">© {new Date().getFullYear()} AuctionPro</Box>
      <nav aria-label="Footer navigation" className="staff-footer-links">
        {(['auctions', 'sellers', 'settings'] as const).map((view) => (
          <Link
            key={view}
            href={`/staff/${view}`}
            onFollow={(event) => {
              event.preventDefault();
              onNavigate(view);
            }}
          >
            {view === 'auctions' ? 'Auctions' : view === 'sellers' ? 'Sellers' : 'Settings'}
          </Link>
        ))}
      </nav>
    </footer>
  );
}

export function StaffLayout({
  view,
  businessName,
  onNavigate,
  children,
}: {
  view: View;
  businessName: string;
  onNavigate: (view: View) => void;
  children: ReactNode;
}) {
  const [navigationOpen, setNavigationOpen] = useState(true);
  const [mode, setMode] = useState(currentMode);
  return (
    <>
      <div id="prototype-header">
        <TopNavigation
          identity={{
            href: '/staff/auctions',
            title: businessName ? `AuctionPro · ${businessName}` : 'AuctionPro',
            onFollow: (event) => {
              event.preventDefault();
              onNavigate('auctions');
            },
          }}
          utilities={[
            {
              type: 'button',
              iconName: 'light-dark',
              disableUtilityCollapse: true,
              ariaLabel: mode === Mode.Dark ? 'Switch to light mode' : 'Switch to dark mode',
              title: mode === Mode.Dark ? 'Switch to light mode' : 'Switch to dark mode',
              onClick: () => {
                const next = mode === Mode.Dark ? Mode.Light : Mode.Dark;
                currentMode = next;
                applyMode(next);
                setMode(next);
              },
            },
          ]}
        />
      </div>
      <AppLayout
        headerSelector="#prototype-header"
        toolsHide
        navigationOpen={navigationOpen}
        onNavigationChange={({ detail }) => setNavigationOpen(detail.open)}
        navigation={
          <SideNavigation
            header={{ text: 'Staff workspace', href: '/staff/auctions' }}
            activeHref={`/staff/${view}`}
            items={[
              { type: 'link', text: 'Auctions', href: '/staff/auctions' },
              { type: 'link', text: 'Sellers', href: '/staff/sellers' },
              { type: 'link', text: 'Settings', href: '/staff/settings' },
            ]}
            onFollow={(event) => {
              event.preventDefault();
              const next = event.detail.href.replace('/staff/', '');
              if (next === 'auctions' || next === 'sellers' || next === 'settings') onNavigate(next);
            }}
          />
        }
        content={children}
      />
    </>
  );
}
