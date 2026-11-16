import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@cloudscape-design/global-styles/index.css';
import { StaffApp } from './app.tsx';
import { localSyntheticEnabled } from '../../../packages/shared/src/local-synthetic.ts';
import type { StaffShellConfig } from './shell.ts';

const appEnv = (import.meta.env.VITE_APP_ENV || 'local') as StaffShellConfig['appEnv'];
const config: StaffShellConfig = {
  apiBaseUrl: import.meta.env.VITE_STAFF_WEB_API_BASE_URL || (import.meta.env.DEV ? '' : 'http://127.0.0.1:3000'),
  appEnv,
  localSynthetic: appEnv === 'local' && localSyntheticEnabled({ dev: import.meta.env.DEV, mode: import.meta.env.VITE_LOCAL_SYNTHETIC_IDENTITY, hostname: window.location.hostname, apiBaseUrl: import.meta.env.VITE_STAFF_WEB_API_BASE_URL || (import.meta.env.DEV ? '' : 'http://127.0.0.1:3000'), browserOrigin: window.location.origin }),
  hostedUiLoginUrl: import.meta.env.VITE_STAFF_WEB_LOGIN_URL,
};

if (import.meta.env.DEV && appEnv === 'local' && !config.localSynthetic) {
  void import('./prototype.tsx');
} else {
  void import('./styles.css');
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <StaffApp config={config} />
      </BrowserRouter>
    </React.StrictMode>,
  );
}
