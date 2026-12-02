import { useState } from 'react';
import { Icon, type IconName } from './components/Icon';
import { Toast } from './components/ui';
import { load } from './lib/storage';
import { fmtCountdown } from './lib/format';
import { AuthFlow, LocationOnboarding, SetNewPassword } from './screens/AuthScreens';
import { BadgesScreen } from './screens/BadgesScreen';
import { AddBathPage, BathPage, SearchPage } from './screens/BathScreens';
import { CheckInFlow } from './screens/CheckInFlow';
import { CollectionScreen } from './screens/CollectionScreens';
import { FriendsScreen } from './screens/FriendScreens';
import { MapScreen } from './screens/MapScreen';
import { LegalPage, ProfilePage } from './screens/ProfileScreens';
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
      {tabs.slice(0, 2)}
      {button}
      {tabs.slice(2)}
    </nav>
  );
}

export function App() {
  const app = useApp();
  // Standort-Erklärung einmal nach der Anmeldung; „Später“ gilt nur für diese Sitzung
  const [onboarding, setOnboarding] = useState(() => !load(LOCATION_ASKED, false));
  // über den Link „Passwort zurücksetzen“ gekommen (siehe index.html)
  const [recovery, setRecovery] = useState(() => !!(window as Window & { __bahnfreiRecovery?: boolean }).__bahnfreiRecovery);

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
      {app.toast && <Toast key={app.toast.id} text={app.toast.text} kind={app.toast.kind} onDone={app.clearToast} />}
    </div>
  );
}
