import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, configured } from './api';
import { App } from './App';
import { AppProvider } from './state/app';
import { NotConfigured, Unavailable } from './screens/NotConfigured';
import type { User } from './api/types';
import '@fontsource-variable/archivo/wdth.css';
import './styles/tokens.css';
import './styles/app.css';
import { installPress } from './lib/press';

const root = createRoot(document.getElementById('root')!);
const START_TIMEOUT_MS = 12_000;

/** Konto laden, aber nie länger als START_TIMEOUT_MS auf dem Ladebildschirm hängen */
function loadUser(): Promise<User | null> {
  return Promise.race([
    api.currentUser(),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), START_TIMEOUT_MS)),
  ]);
}

function start() {
  loadUser().then(
    (user) =>
      root.render(
        <StrictMode>
          <AppProvider initialUser={user}>
            <App />
          </AppProvider>
        </StrictMode>,
      ),
    // Angemeldet, aber Supabase antwortet nicht: sagen, was los ist, statt die Einführung zu zeigen
    () => root.render(<StrictMode><Unavailable key={Date.now()} onRetry={start} /></StrictMode>),
  );
}

installPress();

if (!configured) {
  // Ohne Supabase-Zugangsdaten gebaut: klar sagen, was fehlt, statt eine Anmeldung vorzutäuschen
  root.render(<StrictMode><NotConfigured /></StrictMode>);
} else {
  start();
}

if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
