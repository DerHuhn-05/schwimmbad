import { useState, type FormEvent, type ReactNode } from 'react';
import { api, type User } from '../api';
import { Icon, Mark, type IconName } from '../components/Icon';
import { LegalPage } from './ProfileScreens';

type Mode = 'intro' | 'signup' | 'login' | 'forgot' | 'mail-sent' | 'reset-sent';

const INTRO: { art: ReactNode; title: string; items: string[]; foot?: string }[] = [
  {
    art: <div className="col" style={{ alignItems: 'center', gap: 16 }}><Mark size={88} /><span className="title-1" style={{ fontSize: 34, lineHeight: '38px' }}>bahnfrei</span></div>,
    title: 'Bäder sammeln',
    items: ['Im Bad einchecken – eine Frage beim Öffnen der App.', 'Kurz bewerten: vier Tipps, unter 15 Sekunden.', 'Bäder, Städte, Länder und Badges sammeln, weltweit.'],
  },
  {
    art: <BigIcon name="camera" />,
    title: 'Fotos: das Bad, nicht die Leute',
    items: ['Keine erkennbaren Personen auf deinen Fotos.', 'Halte dich an die Badeordnung. Nie in Umkleiden oder Duschen.', 'Fotos sehen nur deine Freunde.'],
  },
  {
    art: <BigIcon name="bell" />,
    title: 'Mitteilungen',
    items: ['Freundschaftsanfragen und neue Badges.', 'Einmal eine Erinnerung, wenn eine Bewertung unvollständig ist.', 'Alles einzeln abschaltbar. Keine Hinweise, nur weil du in der Nähe eines Bades bist.'],
    foot: 'Auf dem iPhone klappt das, wenn du Bahnfrei zum Home-Bildschirm hinzufügst.',
  },
];

function BigIcon({ name }: { name: IconName }) {
  return <span style={{ color: 'var(--pool-ink)' }}><Icon name={name} size={96} /></span>;
}

function Steps({ step, total }: { step: number; total: number }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between' }}>
      <div className="dots" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i <= step ? 'on' : undefined} />)}</div>
      <span className="foot tabnum">Schritt {step + 1} von {total}</span>
    </div>
  );
}

/** Einführung, Registrierung, Anmeldung, Passwort vergessen. */
export function AuthFlow({ onDone }: { onDone: (u: User, isNew: boolean) => void }) {
  const [mode, setMode] = useState<Mode>('intro');
  const [step, setStep] = useState(0);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tos, setTos] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [legal, setLegal] = useState<'agb' | 'datenschutz' | 'impressum' | null>(null);
  const total = INTRO.length + 1;

  if (legal) return <LegalPage doc={legal} onBack={() => setLegal(null)} />;

  if (mode === 'intro') {
    const s = INTRO[step];
    return (
      <div className="onb">
        <div className="onb-art" style={{ minHeight: 220 }}>{s.art}</div>
        <div className="onb-body">
          <Steps step={step} total={total} />
          <h1 className="title-1">{s.title}</h1>
          <ul>{s.items.map((x) => <li key={x}>{x}</li>)}</ul>
          {s.foot && <p className="foot" style={{ margin: 0 }}>{s.foot}</p>}
          <div className="col" style={{ marginTop: 'auto', gap: 'var(--space-2)' }}>
            <button className="btn btn-secondary btn-block pr" autoFocus onClick={() => (step < INTRO.length - 1 ? setStep(step + 1) : setMode('signup'))}>Weiter</button>
            {step > 0
              ? <button className="btn btn-plain btn-block pr" onClick={() => setStep(step - 1)}>Zurück</button>
              : <button className="btn btn-plain btn-block pr" onClick={() => setMode('login')}>Ich habe schon ein Konto</button>}
          <p className="foot legal-links"><button type="button" className="link" onClick={() => setLegal('impressum')}>Impressum</button> · <button type="button" className="link" onClick={() => setLegal('datenschutz')}>Datenschutz</button></p>
          </div>
        </div>
      </div>
    );
  }

  const go = (m: Mode) => {
    setError(null);
    setMode(m);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'signup' && !/^[A-Za-z0-9_.-]{3,24}$/.test(username)) return setError('Benutzername: 3 bis 24 Zeichen, nur Buchstaben, Ziffern, Punkt, Strich und Unterstrich.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Bitte gib eine gültige E-Mail-Adresse ein.');
    if (mode === 'forgot') {
      setBusy(true);
      await api.resetPassword(email).catch(() => {});
      setBusy(false);
      return go('reset-sent');
    }
    if (password.length < 8) return setError('Das Passwort braucht mindestens 8 Zeichen.');
    if (mode === 'signup' && !tos) return setError('Bitte stimme den Nutzungsbedingungen zu.');
    setBusy(true);
    try {
      if (mode === 'signup') {
        const r = await api.signUp({ username, email, password });
        if (r.needsConfirmation || !r.user) return go('mail-sent');
        onDone(r.user, true);
      } else onDone(await api.signIn(email, password), false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'mail-sent' || mode === 'reset-sent') {
    return (
      <div className="onb">
        <div className="onb-art" style={{ minHeight: 160 }}><BigIcon name="bell" /></div>
        <div className="onb-body">
          <h1 className="title-1">{mode === 'mail-sent' ? 'Fast geschafft' : 'E-Mail ist unterwegs'}</h1>
          <p style={{ margin: 0 }}>
            {mode === 'mail-sent'
              ? <>Wir haben dir eine E-Mail an <b>{email}</b> geschickt. Tipp auf den Link darin, dann bist du angemeldet.</>
              : <>Wenn es ein Konto mit <b>{email}</b> gibt, bekommst du gleich einen Link zum Zurücksetzen.</>}
          </p>
          <p className="foot" style={{ margin: 0 }}>Nichts angekommen? Schau im Spam-Ordner nach.</p>
          <div className="col" style={{ marginTop: 'auto' }}>
            <button className="btn btn-plain btn-block pr" onClick={() => go('login')}>Zur Anmeldung</button>
          </div>
        </div>
      </div>
    );
  }

  const title = mode === 'signup' ? 'Konto anlegen' : mode === 'login' ? 'Anmelden' : 'Passwort vergessen';
  return (
    <div className="onb">
      <div className="onb-art" style={{ minHeight: 140 }}><Mark size={72} /></div>
      <div className="onb-body">
        {mode === 'signup' && <Steps step={total - 1} total={total} />}
        <h1 className="title-1">{title}</h1>
        <form className="col" noValidate onSubmit={submit}>
          {mode === 'signup' && (
            <div className="field">
              <label className="label" htmlFor="a-u">Benutzername</label>
              <input className="input" id="a-u" autoComplete="username" autoCapitalize="off" maxLength={24} placeholder="z. B. bahnenzieher" value={username} onChange={(e) => setUsername(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label className="label" htmlFor="a-m">E-Mail</label>
            <input className="input" id="a-m" type="email" autoComplete="email" placeholder="du@beispiel.de" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {mode !== 'forgot' && (
            <div className="field">
              <label className="label" htmlFor="a-p">Passwort</label>
              <input className="input" id="a-p" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
              {mode === 'signup' && <span className="foot">Mindestens 8 Zeichen.</span>}
            </div>
          )}
          {mode === 'signup' && (
            <>
              <label className="check">
                <input type="checkbox" checked={tos} onChange={(e) => setTos(e.target.checked)} />
                <span>
                  Ich stimme den <button type="button" className="link" onClick={() => setLegal('agb')}>Nutzungsbedingungen</button> zu und habe die{' '}
                  <button type="button" className="link" onClick={() => setLegal('datenschutz')}>Datenschutzerklärung</button> gelesen.
                </span>
              </label>
            </>
          )}
          {error && <p className="err shake" role="alert" style={{ margin: 0 }}><Icon name="alert" className="sm" /><span>{error}</span></p>}
          <button className="btn btn-secondary btn-block pr" disabled={busy}>
            {busy ? 'Einen Moment …' : mode === 'signup' ? 'Konto anlegen' : mode === 'login' ? 'Anmelden' : 'Link schicken'}
          </button>
        </form>
        <div className="col" style={{ gap: 0, marginTop: 'auto' }}>
          {mode === 'signup' && <button className="btn btn-plain btn-block pr" onClick={() => go('login')}>Ich habe schon ein Konto</button>}
          {mode === 'login' && (
            <>
              <button className="btn btn-plain btn-block pr" onClick={() => go('signup')}>Neues Konto anlegen</button>
              <button className="btn btn-plain btn-block pr" onClick={() => go('forgot')}>Passwort vergessen</button>
            </>
          )}
          {mode === 'forgot' && <button className="btn btn-plain btn-block pr" onClick={() => go('login')}>Zurück zur Anmeldung</button>}
          <p className="foot legal-links"><button type="button" className="link" onClick={() => setLegal('impressum')}>Impressum</button> · <button type="button" className="link" onClick={() => setLegal('datenschutz')}>Datenschutz</button></p>
        </div>
      </div>
    </div>
  );
}

/** Nach dem Link aus „Passwort vergessen“: neues Passwort setzen. */
export function SetNewPassword({ onDone }: { onDone: (u: User) => void }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return setError('Das Passwort braucht mindestens 8 Zeichen.');
    try {
      onDone(await api.setPassword(pw));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="onb">
      <div className="onb-art" style={{ minHeight: 140 }}><Mark size={72} /></div>
      <form className="onb-body" onSubmit={submit} noValidate>
        <h1 className="title-1">Neues Passwort</h1>
        <div className="field">
          <label className="label" htmlFor="n-p">Neues Passwort</label>
          <input className="input" id="n-p" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
          <span className="foot">Mindestens 8 Zeichen.</span>
        </div>
        {error && <p className="err" role="alert" style={{ margin: 0 }}><Icon name="alert" className="sm" /><span>{error}</span></p>}
        <button className="btn btn-secondary btn-block pr">Passwort speichern</button>
      </form>
    </div>
  );
}

/** Erklärung vor der Standort-Abfrage (danach fragt das iPhone selbst). */
export function LocationOnboarding({ onAllow, onLater }: { onAllow: () => void; onLater: () => void }) {
  return (
    <div className="onb">
      <div className="onb-art" style={{ minHeight: 220 }}><BigIcon name="locate" /></div>
      <div className="onb-body">
        <h1 className="title-1">Dein Standort</h1>
        <ul>
          <li>Wir fragen den Standort nur ab, wenn die App geöffnet ist.</li>
          <li>Gespeichert wird nur das Bad deines Check-ins, keine Bewegungsspur.</li>
          <li>Niemand sonst sieht, wo du bist.</li>
        </ul>
        <p className="foot" style={{ margin: 0 }}>Danach fragt dein iPhone um Erlaubnis. Ohne Standort kannst du Bäder suchen und ansehen, aber nicht einchecken.</p>
        <div className="col" style={{ marginTop: 'auto', gap: 'var(--space-2)' }}>
          <button className="btn btn-secondary btn-block pr" autoFocus onClick={onAllow}>Standort erlauben</button>
          <button className="btn btn-plain btn-block pr" onClick={onLater}>Später</button>
        </div>
      </div>
    </div>
  );
}

/** Einmal beim Start: Mitteilungen erklären. „Einschalten“ fragt das Gerät und aktiviert alle Arten. */
export function NotifyOnboarding({ needsHome, busy, onAllow, onLater }: { needsHome: boolean; busy: boolean; onAllow: () => void; onLater: () => void }) {
  return (
    <div className="onb">
      <div className="onb-art" style={{ minHeight: 220 }}><BigIcon name="bell" /></div>
      <div className="onb-body">
        <h1 className="title-1">Mitteilungen</h1>
        <ul>
          <li>Wenn dir jemand eine Freundschaftsanfrage schickt oder sie annimmt.</li>
          <li>Wenn Freunde einchecken.</li>
          <li>Erinnerung, eine Bewertung zu ergänzen, und Neues zur Saison.</li>
        </ul>
        {needsHome ? (
          <p className="foot" style={{ margin: 0 }}>Auf dem iPhone gehen Mitteilungen nur in der App auf dem Home-Bildschirm: Safari › Teilen › „Zum Home-Bildschirm“. Danach fragen wir hier noch einmal.</p>
        ) : (
          <p className="foot" style={{ margin: 0 }}>Danach fragt dein Gerät um Erlaubnis. Im Profil kannst du jede Art einzeln wieder ausschalten.</p>
        )}
        <div className="col" style={{ marginTop: 'auto', gap: 'var(--space-2)' }}>
          {!needsHome && <button className="btn btn-secondary btn-block pr" autoFocus disabled={busy} onClick={onAllow}>{busy ? 'Einen Moment …' : 'Mitteilungen einschalten'}</button>}
          <button className="btn btn-plain btn-block pr" onClick={onLater}>{needsHome ? 'Verstanden' : 'Später'}</button>
        </div>
      </div>
    </div>
  );
}
