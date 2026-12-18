import { useEffect, useRef, useState } from 'react';
import { api, type NotifyPrefs } from './api';
import { enablePush, pushState, refreshPush, type PushState } from './lib/push';
import { Icon, type IconName } from './components/Icon';
import { Toast } from './components/ui';
import { Celebration } from './components/Celebration';
import { RecapSheet } from './components/Recap';
import { StatusBars } from './components/StatusBars';
import { lastWeek, lastYear, recap } from './lib/recap';
import { load, save } from './lib/storage';
import { fmtCountdown } from './lib/format';
import { AuthFlow, LocationOnboarding, NotifyOnboarding, SetNewPassword } from './screens/AuthScreens';
import { BadgesScreen } from './screens/BadgesScreen';
import { AddBathPage, BathPage, SearchPage } from './screens/BathScreens';
import { CheckInFlow } from './screens/CheckInFlow';
import { CollectionScreen } from './screens/CollectionScreens';
import { FriendsScreen, offerFriend } from './screens/FriendScreens';
import { MapScreen } from './screens/MapScreen';
import { LegalPage, ProfilePage } from './screens/ProfileScreens';
import { AdminPage } from './screens/AdminScreens';
import { LOCATION_ASKED, useApp, useNow, type Route, type Tab } from './state/app';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'map', label: 'Karte', icon: 'map' },
  { id: 'collection', label: 'Bäder', icon: 'pool' },
  { id: 'friends', label: 'Freunde', icon: 'friends' },
  { id: 'badges', label: 'Badges', icon: 'badge' },
];

function RouteView({ r }: { r: Route }) {
  const app = useApp();
  switch (r.kind) {
    case 'bath': return <BathPage id={r.id} />;
    case 'search': return <SearchPage />;
    case 'addBath': return <AddBathPage name={r.name} />;
    case 'profile': return <ProfilePage />;
    case 'legal': return <LegalPage doc={r.doc} onBack={app.pop} />;
    case 'admin': return <AdminPage />;
  }
}

/** Tab-Bar: vier Bereiche, Einchecken in der Mitte (gesperrt als Countdown). */
function TabBar() {
  const app = useApp();
  const now = useNow(!!app.lockedUntil && app.lockedUntil > Date.now());
  const left = app.lockedUntil ? app.lockedUntil - now : 0;
  const button = (
    <button key="checkin" className="tab pr" aria-label={left > 0 ? `Einchecken gesperrt, noch ${fmtCountdown(left)}` : 'Einchecken'} onClick={() => app.setFlow({ k: 'locating' })}>
      <span className={`tab-checkin${left > 0 ? ' locked' : ''}`}><Icon name={left > 0 ? 'lock' : 'checkin'} /></span>
    </button>
  );
  const tabs = TABS.map((t) => {
    const on = app.tab === t.id && !app.stack.length;
    return (
      <button key={t.id} className="tab" aria-current={on ? 'page' : undefined} onClick={() => app.setTab(t.id)}>
        <Icon name={t.icon} filled={on} />
        {t.label}
      </button>
    );
  });
  return (
    <nav className="tabbar" aria-label="Hauptnavigation">
      <StatusBars />
      {tabs.slice(0, 2)}
      {button}
      {tabs.slice(2)}
    </nav>
  );
}

/**
 * Ziel aus einer Push-Mitteilung öffnen: ?open=friends | bath:<id> | checkin:<id>
 * Kommt beim Start über die Adresse oder bei offener App als Nachricht vom Service Worker.
 */
function useOpenFromPush() {
  const app = useApp();
  const pending = useRef<string | null>(new URLSearchParams(location.search).get('open'));
  useEffect(() => {
    if (pending.current) history.replaceState(null, '', location.pathname);
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'open') pending.current = new URL(e.data.url, location.href).searchParams.get('open');
      app.bump();
    };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = pending.current;
    if (!v || !app.user) return;
    const [k, id] = v.split(':');
    if (k === 'checkin') {
      const c = app.checkins.find((x) => x.id === id);
      if (!c) return; // Check-ins noch nicht geladen: beim nächsten Durchlauf
      app.setTab('collection');
      app.setFlow({ k: 'rate', bath: c.bath, existing: c });
    } else if (k === 'bath' && id) app.push({ kind: 'bath', id });
    else if (k === 'friends') app.setTab('friends');
    else if (k === 'map') app.setTab('map');
    else if (k === 'recap') {
      const p = id === 'year' ? lastYear() : lastWeek();
      if (p) {
        markRecap(p.key);
        app.showRecap(p);
      }
    }
    else if (k === 'admin') app.push({ kind: 'admin' });
    else if (k === 'add' && id) {
      offerFriend(decodeURIComponent(id));
      app.setTab('friends');
      app.bump();
    }
    pending.current = null;
  }, [app.user, app.checkins, app.version]); // eslint-disable-line react-hooks/exhaustive-deps
}

const PUSH_ASKED = 'bahnfrei-push-asked';
const RECAP_SEEN = 'bahnfrei-recap-seen';
const markRecap = (key: string) => save(RECAP_SEEN, [key, ...load<string[]>(RECAP_SEEN, []).filter((k) => k !== key)].slice(0, 20));

/** Rückblick einmal von selbst zeigen: Jahr (ab 28.12.) vor Woche (montags für die Vorwoche), nur mit Check-ins */
function useAutoRecap(ready: boolean) {
  const app = useApp();
  useEffect(() => {
    if (!ready || !app.checkins.length || app.recap || app.flow || app.celebrations.length) return;
    const seen = load<string[]>(RECAP_SEEN, []);
    const p = [lastYear(), lastWeek()].find((x) => x && !seen.includes(x.key) && recap(app.checkins, x).count > 0);
    if (!p) return;
    markRecap(p.key);
    app.showRecap(p);
  }, [ready, app.checkins]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function App() {
  const app = useApp();
  useOpenFromPush();
  // Beim Öffnen: Geräte-Anmeldung auffrischen (höchstens wöchentlich). Fällige Mitteilungen verschickt der Zeitplan.
  useEffect(() => {
    if (!app.user) return;
    refreshPush();
  }, [app.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Standort-Erklärung einmal nach der Anmeldung; „Später“ gilt nur für diese Sitzung
  const [onboarding, setOnboarding] = useState(() => !load(LOCATION_ASKED, false));
  // Danach einmal je Gerät nach Mitteilungen fragen (solange sie aus sind); bei „needs-home“ wieder, sobald installiert
  const [pushAsk, setPushAsk] = useState<PushState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    if (!app.user) return;
    const asked = load<string | null>(PUSH_ASKED, null);
    pushState().then((st) => {
      if ((st === 'off' && asked !== 'off') || (st === 'needs-home' && !asked)) setPushAsk(st);
    }).catch(() => {});
  }, [app.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const closePushAsk = () => {
    if (pushAsk) save(PUSH_ASKED, pushAsk);
    setPushAsk(null);
  };
  const allowPush = async () => {
    setPushBusy(true);
    try {
      const st = await enablePush();
      if (st === 'on') {
        const all = Object.fromEntries(Object.keys(app.user!.notif).map((k) => [k, true])) as unknown as NotifyPrefs;
        app.setUser(await api.updateUser({ notif: all }));
        app.notify('Mitteilungen sind eingeschaltet – alle Arten aktiv.', 'success');
      } else if (st === 'denied') {
        app.notify('Du hast Mitteilungen abgelehnt. Erlauben kannst du sie später in den Einstellungen deines Geräts.', 'error');
      }
    } catch (e) {
      app.notify((e as Error).message, 'error');
    } finally {
      setPushBusy(false);
      closePushAsk();
    }
  };
  // über den Link „Passwort zurücksetzen“ gekommen (siehe index.html)
  const [recovery, setRecovery] = useState(() => !!(window as Window & { __bahnfreiRecovery?: boolean }).__bahnfreiRecovery);

  const main = !!app.user && !recovery && !(onboarding && app.location.status === 'off') && !pushAsk;
  useAutoRecap(main);

  let body;
  if (!app.user) {
    body = (
      <AuthFlow
        onDone={(u, isNew) => {
          app.setUser(u);
          app.setTab('map');
          if (isNew) app.notify(`Willkommen, ${u.username}!`, 'success');
        }}
      />
    );
  } else if (recovery) {
    body = (
      <SetNewPassword
        onDone={(u) => {
          app.setUser(u);
          setRecovery(false);
          app.notify('Dein neues Passwort ist gespeichert.', 'success');
        }}
      />
    );
  } else if (onboarding && app.location.status === 'off') {
    body = <LocationOnboarding onAllow={() => (app.requestLocation(), setOnboarding(false))} onLater={() => setOnboarding(false)} />;
  } else if (pushAsk) {
    body = <NotifyOnboarding needsHome={pushAsk === 'needs-home'} busy={pushBusy} onAllow={allowPush} onLater={closePushAsk} />;
  } else {
    body = (
      <>
        {app.tab === 'map' && <MapScreen />}
        {app.tab === 'collection' && <CollectionScreen />}
        {app.tab === 'friends' && <FriendsScreen />}
        {app.tab === 'badges' && <BadgesScreen />}
        <TabBar />
        {app.stack.map((r, i) => (
          <div key={i} hidden={i < app.stack.length - 1}>
            <RouteView r={r} />
          </div>
        ))}
        <CheckInFlow />
      </>
    );
  }

  return (
    <div className="app">
      {body}
      {app.recap && app.user && <RecapSheet r={recap(app.checkins, app.recap)} onClose={() => app.showRecap(null)} />}
      <Celebration />
      {app.toast && <Toast key={app.toast.id} text={app.toast.text} kind={app.toast.kind} onDone={app.clearToast} />}
    </div>
  );
}
