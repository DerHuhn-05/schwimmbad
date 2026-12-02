import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, configured } from './api';
import { App } from './App';
import { AppProvider } from './state/app';
import { NotConfigured } from './screens/NotConfigured';
import './styles/tokens.css';
import './styles/app.css';

const root = createRoot(document.getElementById('root')!);

if (!configured) {
  // Ohne Supabase-Zugangsdaten gebaut: klar sagen, was fehlt, statt eine Anmeldung vorzutäuschen
  root.render(<StrictMode><NotConfigured /></StrictMode>);
} else {
  api.currentUser()
    .catch(() => null)
    .then((user) =>
      root.render(
        <StrictMode>
          <AppProvider initialUser={user}>
            <App />
          </AppProvider>
        </StrictMode>,
      ),
    );
}

if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
