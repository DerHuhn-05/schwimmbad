import { useState } from 'react';
import { BATH_TYPES, MAIN_TYPES, api, type NotifyPrefs } from '../api';
import { Icon } from '../components/Icon';
import { Avatar, Chips, Confirm, Page } from '../components/ui';
import { PushSwitch } from '../components/PushSwitch';
import { legalDoc, legalMissing } from '../lib/legal';
import { useApp } from '../state/app';

// Welche Mitteilungen es gibt (supabase/push.sql). Neue Badges zeigt die App direkt beim Check-in.
const NOTIFY: [keyof NotifyPrefs, string, string][] = [
  ['req', 'Freundschaftsanfragen', 'Anfrage bekommen oder angenommen, sofort'],
  ['friend', 'Freund hat eingecheckt', 'Sofort, für alle deine Freunde'],
  ['incomplete', 'Bewertung ergänzen', 'Einmal, 2 Stunden nach dem Check-in, wenn noch nichts ergänzt ist'],
  ['streak', 'Serie in Gefahr', 'Sonntagnachmittag, wenn deine Wochenserie sonst reißt'],
  ['recap', 'Wochen- und Jahresrückblick', 'Montags für die Vorwoche, Ende Dezember fürs ganze Jahr'],
];

/** Profil & Einstellungen, Datenexport, Abmelden, Konto löschen, Rechtliches. */
export function ProfilePage() {
  const app = useApp();
  const u = app.user!;
  const [home, setHome] = useState(u.homeCity);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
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
        <PushSwitch />
        <div className="list">
          {NOTIFY.map(([k, t, d]) => (
            <label key={k} className="li">
              <span className="grow"><span className="t" style={{ display: 'block' }}>{t}</span><span className="foot">{d}</span></span>
              <input type="checkbox" className="toggle" checked={u.notif[k]} onChange={(e) => update({ notif: { ...u.notif, [k]: e.target.checked } })} />
            </label>
          ))}
        </div>
        <p className="foot" style={{ margin: 0 }}>Welche Mitteilungen du bekommst, stellst du hier ein. Hinweise, nur weil du in der Nähe eines Bades bist, gibt es bewusst nicht.</p>


        {u.isAdmin && (
          <>
            <span className="cap">Admin</span>
            <div className="list">
              <button className="li" onClick={() => app.push({ kind: 'admin' })}><Icon name="shield" /><span className="grow">Admin-Bereich</span><Icon name="chev" className="chev" /></button>
            </div>
            <p className="foot" style={{ margin: 0 }}>Vorschläge prüfen, Admins verwalten. Bäder bearbeitest du direkt auf der Bad-Seite.</p>
          </>
        )}

        <span className="cap">Konto</span>
        <div className="list">
          <button className="li" onClick={exportData}><Icon name="share" /><span className="grow">Daten exportieren (JSON)</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => app.push({ kind: 'legal', doc: 'impressum' })}><Icon name="flag" /><span className="grow">Impressum</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => app.push({ kind: 'legal', doc: 'datenschutz' })}><Icon name="lock" /><span className="grow">Datenschutzerklärung</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => app.push({ kind: 'legal', doc: 'agb' })}><Icon name="pen" /><span className="grow">Nutzungsbedingungen</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => (setConfirmOut(true), setConfirmDelete(false))}><Icon name="logout" /><span className="grow">Abmelden</span></button>
          <button className="li" onClick={() => (setConfirmDelete(true), setConfirmOut(false))} style={{ color: 'var(--lane-ink)' }}><Icon name="trash" /><span className="grow">Konto löschen</span></button>
        </div>
        {confirmOut && (
          <Confirm
            text={api.pending()
              ? `Achtung: ${api.pending()} Check-in${api.pending() > 1 ? 's warten' : ' wartet'} noch auf Netz und ${api.pending() > 1 ? 'gehen' : 'geht'} beim Abmelden verloren. Erst mit Netz öffnen, dann abmelden.`
              : 'Möchtest du dich wirklich abmelden? Deine Check-ins bleiben gespeichert, du kannst dich jederzeit wieder anmelden.'}
            action="Abmelden"
            icon="logout"
            onConfirm={signOut}
            onCancel={() => setConfirmOut(false)}
          />
        )}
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

export function LegalPage({ doc, onBack }: { doc: 'impressum' | 'datenschutz' | 'agb'; onBack: () => void }) {
  const d = legalDoc(doc);
  return (
    <Page onBack={onBack} title={d.title}>
      <div className="col legal" style={{ marginTop: 'var(--space-3)' }}>
        {legalMissing() && <span className="pill" style={{ alignSelf: 'flex-start', color: 'var(--lane-ink)' }}>Angaben zum Betreiber fehlen noch</span>}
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
