import { useState } from 'react';
import { BATH_TYPES, MAIN_TYPES, api, type NotifyPrefs } from '../api';
import { Icon } from '../components/Icon';
import { Avatar, Chips, Confirm, Page } from '../components/ui';
import { LEGAL } from '../lib/legal';
import { useApp } from '../state/app';

const NOTIFY: [keyof NotifyPrefs, string, string][] = [
  ['req', 'Freundschaftsanfragen', 'In-App und Push, sofort'],
  ['friend', 'Freund hat eingecheckt', 'Push, sofort'],
  ['badge', 'Neues Badge', 'In-App'],
  ['incomplete', 'Bewertung unvollständig', 'Push, einmal nach 2 Stunden'],
  ['season', 'Freibad-Saisonstart in der Nähe', 'Push, einmal pro Saison'],
  ['mail', 'Erinnerung nach 6 Tagen ohne Check-in', 'E-Mail'],
];

/** Profil & Einstellungen, Datenexport, Abmelden, Konto löschen, Rechtliches. */
export function ProfilePage() {
  const app = useApp();
  const u = app.user!;
  const [home, setHome] = useState(u.homeCity);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const names = MAIN_TYPES.map((t) => BATH_TYPES[t].name);

  const update = async (patch: Parameters<typeof api.updateUser>[0]) => {
    try {
      app.setUser(await api.updateUser(patch));
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };

  const exportData = async () => {
    try {
      const data = JSON.stringify(await api.exportData(), null, 2);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = `bahnfrei-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };

  const signOut = async () => {
    await api.signOut();
    app.setUser(null);
  };

  const remove = async () => {
    try {
      await api.deleteAccount();
      app.setUser(null);
      app.notify('Dein Konto ist gelöscht.');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };

  return (
    <Page onBack={app.pop} title="Profil">
      <div className="col" style={{ gap: 'var(--space-4)', marginTop: 'var(--space-3)' }}>
        <div className="row" style={{ gap: 'var(--space-3)' }}>
          <Avatar name={u.username} size={56} />
          <div>
            <h1 className="title-2">{u.username}</h1>
            <span className="sub">Privates Profil · nur Freunde sehen deine Sammlung</span>
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="p-home">Heimatstadt</label>
          <input className="input" id="p-home" value={home} placeholder="z. B. Köln" onChange={(e) => setHome(e.target.value)} onBlur={() => home !== u.homeCity && update({ homeCity: home.trim() })} />
          <span className="foot">Für die Statistik „Bäder außerhalb der Heimat“.</span>
        </div>
        <div className="field">
          <div className="label">Lieblings-Badtyp</div>
          <Chips label="Lieblings-Badtyp" options={names} value={u.favType ? BATH_TYPES[u.favType].name : null} onChange={(n) => update({ favType: MAIN_TYPES[names.indexOf(n)] })} />
        </div>

        <span className="cap">Mitteilungen</span>
        <div className="list">
          {NOTIFY.map(([k, t, d]) => (
            <label key={k} className="li">
              <span className="grow"><span className="t" style={{ display: 'block' }}>{t}</span><span className="foot">{d}</span></span>
              <input type="checkbox" className="toggle" checked={u.notif[k]} onChange={(e) => update({ notif: { ...u.notif, [k]: e.target.checked } })} />
            </label>
          ))}
        </div>
        <p className="foot" style={{ margin: 0 }}>Push klappt auf dem iPhone nur, wenn Bahnfrei zum Home-Bildschirm hinzugefügt ist. Hinweise, nur weil du in der Nähe eines Bades bist, gibt es bewusst nicht.</p>

        <span className="cap">Karte</span>
        <div className="list">
          <label className="li">
            <span className="grow"><span className="t" style={{ display: 'block' }}>Hotel- und Mitgliederbäder zeigen</span><span className="foot">Standardmäßig ausgeblendet</span></span>
            <input type="checkbox" className="toggle" checked={app.showHotel} onChange={(e) => app.setShowHotel(e.target.checked)} />
          </label>
        </div>

        <span className="cap">Konto</span>
        <div className="list">
          <button className="li" onClick={exportData}><Icon name="share" /><span className="grow">Daten exportieren (JSON)</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => app.push({ kind: 'legal', doc: 'impressum' })}><Icon name="flag" /><span className="grow">Impressum</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => app.push({ kind: 'legal', doc: 'datenschutz' })}><Icon name="lock" /><span className="grow">Datenschutzerklärung</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => app.push({ kind: 'legal', doc: 'agb' })}><Icon name="pen" /><span className="grow">Nutzungsbedingungen</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={signOut}><Icon name="back" /><span className="grow">Abmelden</span></button>
          <button className="li" onClick={() => setConfirmDelete(true)} style={{ color: 'var(--lane-ink)' }}><Icon name="trash" /><span className="grow">Konto löschen</span></button>
        </div>
        {confirmDelete && (
          <Confirm
            text="Dein Konto wird mit allen Check-ins, Bewertungen und Fotos gelöscht. Das lässt sich nicht rückgängig machen."
            action="Endgültig löschen"
            onConfirm={remove}
            onCancel={() => setConfirmDelete(false)}
          />
        )}
        <p className="foot" style={{ margin: 0 }}>{u.email} · Kartendaten © OpenStreetMap-Mitwirkende · Ländergrenzen: Natural Earth</p>
      </div>
    </Page>
  );
}

export function LegalPage({ doc, onBack }: { doc: keyof typeof LEGAL; onBack: () => void }) {
  const d = LEGAL[doc];
  return (
    <Page onBack={onBack} title={d.title}>
      <div className="col legal" style={{ marginTop: 'var(--space-3)' }}>
        <span className="pill" style={{ alignSelf: 'flex-start' }}>Entwurf – muss rechtlich geprüft werden</span>
        <h1 className="title-2">{d.title}</h1>
        {d.sections.map((s, i) => (
          <div key={i}>
            {s.heading && <h3>{s.heading}</h3>}
            <ul>{s.items.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        ))}
      </div>
    </Page>
  );
}
