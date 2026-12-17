import { useCallback, useEffect, useState } from 'react';
import { Mark } from '../components/Icon';

/** Wird gezeigt, wenn die App ohne VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY gebaut wurde. */
export function NotConfigured() {
  return (
    <div className="app">
      <div className="onb">
        <div className="onb-art" style={{ minHeight: 180 }}><Mark size={80} /></div>
        <div className="onb-body">
          <h1 className="title-1">Bahnfrei ist noch nicht eingerichtet</h1>
          <p style={{ margin: 0 }}>Diese Version wurde ohne Verbindung zur Datenbank gebaut. Anmelden und Registrieren gehen deshalb noch nicht.</p>
          <p className="sub" style={{ margin: 0 }}>
            Für die Betreiberin oder den Betreiber: Im GitHub-Repo unter Settings › Secrets and variables › Actions die Secrets
            <b> VITE_SUPABASE_URL</b> und <b>VITE_SUPABASE_ANON_KEY</b> anlegen und den Workflow „Web-App veröffentlichen“ neu starten.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Wird gezeigt, wenn Supabase beim Start nicht (rechtzeitig) antwortet. Versucht es alle 30 Sekunden selbst erneut. */
export function Unavailable({ onRetry }: { onRetry: () => void }) {
  const [busy, setBusy] = useState(false);
  const retry = useCallback(() => {
    setBusy(true);
    onRetry();
  }, [onRetry]);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && retry(), 30_000);
    return () => clearInterval(t);
  }, [retry]);
  return (
    <div className="app">
      <div className="onb">
        <div className="onb-art" style={{ minHeight: 180 }}><Mark size={80} /></div>
        <div className="onb-body">
          <h1 className="title-1">Bahnfrei ist gerade nicht erreichbar</h1>
          <p style={{ margin: 0 }}>Der Server antwortet im Moment nicht. Deine Daten sind sicher – versuch es gleich noch einmal.</p>
          <button className="btn btn-primary" disabled={busy} onClick={retry}>{busy ? 'Verbinde …' : 'Erneut versuchen'}</button>
        </div>
      </div>
    </div>
  );
}
