import { useEffect, useState } from 'react';
import { PUSH_TEXT, disablePush, enablePush, pushState, type PushState } from '../lib/push';
import { useApp } from '../state/app';
import { Icon } from './Icon';

/** Push auf diesem Gerät ein- und ausschalten (fragt die Erlaubnis nur nach Antippen ab). */
export function PushSwitch() {
  const app = useApp();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    pushState().then(setState).catch(() => setState('unsupported'));
  }, []);
  if (!state) return null;
  const toggle = async () => {
    setBusy(true);
    try {
      const next = state === 'on' ? await disablePush() : await enablePush();
      setState(next);
      if (next === 'on') app.notify('Mitteilungen sind eingeschaltet.', 'success');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const canToggle = state === 'on' || state === 'off';
  return (
    <div className="list">
      <label className="li">
        <span className="type-ic"><Icon name="bell" /></span>
        <span className="grow">
          <span className="t" style={{ display: 'block' }}>Mitteilungen auf diesem Gerät</span>
          <span className="foot">{state === 'on' ? 'Eingeschaltet' : PUSH_TEXT[state]}</span>
        </span>
        {canToggle && <input type="checkbox" className="toggle" checked={state === 'on'} disabled={busy} onChange={toggle} aria-label="Mitteilungen auf diesem Gerät" />}
      </label>
    </div>
  );
}

/** Einmaliger Hinweis (z. B. im Freunde-Bereich), solange Push aus ist; „Später“ merkt sich das Gerät. */
export function PushHint() {
  const [state, setState] = useState<PushState | null>(null);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('bahnfrei-push-hint') === 'later';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    pushState().then(setState).catch(() => {});
  }, []);
  if (hidden || (state !== 'off' && state !== 'needs-home')) return null;
  const later = () => {
    try {
      localStorage.setItem('bahnfrei-push-hint', 'later');
    } catch {
      /* egal */
    }
    setHidden(true);
  };
  return (
    <div className="banner" style={{ marginBottom: 'var(--space-4)' }}>
      <Icon name="bell" />
      <span className="grow">
        {state === 'needs-home'
          ? 'Erfahre, wenn Freunde anfragen oder schwimmen: Leg Bahnfrei auf den Home-Bildschirm (Safari › Teilen › „Zum Home-Bildschirm“).'
          : 'Erfahre, wenn Freunde anfragen oder schwimmen. Schalte Mitteilungen im Profil ein.'}
      </span>
      <button className="btn btn-plain pr" style={{ padding: '0 8px' }} onClick={later}>Später</button>
    </div>
  );
}
