import { useEffect, useState } from 'react';
import { BATH_TYPES, MAIN_TYPES, api, type BathType, type PublicProfile, type Suggestion, type SuggestionKind } from '../api';
import { Icon } from '../components/Icon';
import { Avatar, Chips, Confirm, Empty, Page, Spinner } from '../components/ui';
import { ago } from '../lib/format';
import { useApp } from '../state/app';

const KIND: Record<SuggestionKind, { title: string; icon: 'plus' | 'pen' | 'calendar' | 'alert' }> = {
  new_bath: { title: 'Neues Bad', icon: 'plus' },
  change: { title: 'Änderung', icon: 'pen' },
  seasonal_closed: { title: 'Saisonal geschlossen', icon: 'calendar' },
  closed: { title: 'Dauerhaft geschlossen', icon: 'alert' },
};

/** Admin-Bereich: Vorschläge prüfen und Admins verwalten. */
export function AdminPage() {
  const app = useApp();
  if (!app.user?.isAdmin) {
    return <Page onBack={app.pop} title="Admin"><Empty icon="lock">Diesen Bereich sehen nur Admins.</Empty></Page>;
  }
  return (
    <Page onBack={app.pop} title="Admin-Bereich">
      <div className="col" style={{ gap: 'var(--space-5)', marginTop: 'var(--space-3)' }}>
        <h1 className="title-1">Admin-Bereich</h1>
        <Suggestions />
        <Admins />
      </div>
    </Page>
  );
}

function Suggestions() {
  const app = useApp();
  const [list, setList] = useState<Suggestion[] | null>(null);
  const [err, setErr] = useState(false);
  const load = () => {
    setErr(false);
    api.pendingSuggestions().then(setList).catch((e) => {
      setErr(true);
      app.notify((e as Error).message, 'error');
    });
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  const done = (id: string) => setList((l) => l?.filter((s) => s.id !== id) ?? null);
  return (
    <div className="col" style={{ gap: 'var(--space-3)' }}>
      <div className="section-h"><span className="cap">Vorschläge prüfen</span>{list && list.length > 0 && <span className="pill">{list.length}</span>}</div>
      {err && <button className="btn btn-plain pr" onClick={load}>Erneut laden</button>}
      {!list && !err && <Spinner />}
      {list?.length === 0 && <p className="sub" style={{ margin: 0 }}>Alles geprüft – keine offenen Vorschläge.</p>}
      {list?.map((s) => <SuggestionCard key={s.id} s={s} onDone={() => done(s.id)} />)}
    </div>
  );
}

function SuggestionCard({ s, onDone }: { s: Suggestion; onDone: () => void }) {
  const app = useApp();
  const p = s.payload as { name?: string; type?: BathType; city?: string; note?: string; point?: { lat: number; lng: number } | null };
  const editable = s.kind === 'change' || s.kind === 'new_bath';
  const [name, setName] = useState(p.name ?? s.bath?.name ?? '');
  const [type, setType] = useState<BathType | null>(p.type ?? s.bath?.type ?? null);
  const [city, setCity] = useState(p.city ?? s.bath?.city ?? '');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const typeNames = MAIN_TYPES.map((t) => BATH_TYPES[t].name);

  const review = async (accept: boolean) => {
    setBusy(true);
    try {
      const changes = accept && editable ? { name: name.trim(), type, city: city.trim() } : {};
      await api.reviewSuggestion(s.id, accept, changes);
      app.notify(accept ? 'Angenommen und übernommen' : 'Abgelehnt', accept ? 'success' : 'info');
      if (accept) app.bump();
      onDone();
    } catch (e) {
      app.notify((e as Error).message, 'error');
      setBusy(false);
    }
  };

  const diff = (label: string, before: string | undefined, after: string | undefined) =>
    after && after !== before ? (
      <div className="row" style={{ gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <span className="foot">{label}:</span>
        {before && <s className="sub">{before}</s>}
        <b>{after}</b>
      </div>
    ) : null;

  return (
    <div className="card col" style={{ gap: 'var(--space-3)' }}>
      <div className="row" style={{ gap: 'var(--space-3)' }}>
        <span className="type-ic"><Icon name={KIND[s.kind].icon} /></span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="t" style={{ fontWeight: 600 }}>{KIND[s.kind].title}: {s.bath?.name ?? p.name ?? 'Unbekannt'}</div>
          <span className="foot">von {s.by} · {ago(s.at)}{s.bath?.city ? ` · ${s.bath.city}` : p.city ? ` · ${p.city}` : ''}</span>
        </div>
        {s.bath && (
          <button className="icon-btn pr" aria-label="Bad ansehen" onClick={() => app.push({ kind: 'bath', id: s.bath!.id })}><Icon name="chev" /></button>
        )}
      </div>

      {s.kind === 'change' && !editing && (
        <div className="col" style={{ gap: 'var(--space-1)' }}>
          {diff('Name', s.bath?.name, p.name)}
          {diff('Typ', s.bath ? BATH_TYPES[s.bath.type].name : undefined, p.type ? BATH_TYPES[p.type].name : undefined)}
          {!diff('Name', s.bath?.name, p.name) && !diff('Typ', s.bath?.type, p.type) && <span className="foot">Keine Änderung an Name oder Typ.</span>}
        </div>
      )}
      {s.kind === 'new_bath' && !editing && (
        <span className="sub">{p.type ? BATH_TYPES[p.type].name : 'Typ offen'} · {p.point ? `${p.point.lat.toFixed(4)}, ${p.point.lng.toFixed(4)}` : 'kein Standort'}</span>
      )}
      {p.note && <p className="quote" style={{ margin: 0 }}>„{p.note}“</p>}

      {editing && (
        <div className="col" style={{ gap: 'var(--space-3)' }}>
          <div className="field">
            <label className="label" htmlFor={`n-${s.id}`}>Name</label>
            <input className="input" id={`n-${s.id}`} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label className="label" htmlFor={`c-${s.id}`}>Ort</label>
            <input className="input" id={`c-${s.id}`} value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div className="field">
            <div className="label">Badtyp</div>
            <Chips label="Badtyp" options={typeNames} value={type ? BATH_TYPES[type].name : null} onChange={(n) => setType(MAIN_TYPES[typeNames.indexOf(n)])} />
          </div>
        </div>
      )}

      <div className="row" style={{ gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <button className="btn btn-secondary pr grow" disabled={busy} onClick={() => review(true)}><Icon name="check" />{editing ? 'So übernehmen' : 'Annehmen'}</button>
        <button className="btn btn-plain pr" disabled={busy} onClick={() => review(false)}>Ablehnen</button>
        {editable && !editing && <button className="btn btn-plain pr" disabled={busy} onClick={() => setEditing(true)}><Icon name="pen" />Anpassen</button>}
      </div>
    </div>
  );
}

function Admins() {
  const app = useApp();
  const [admins, setAdmins] = useState<PublicProfile[] | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PublicProfile[]>([]);
  const [ask, setAsk] = useState<{ user: PublicProfile; on: boolean } | null>(null);
  const load = () => api.admins().then(setAdmins).catch((e) => app.notify((e as Error).message, 'error'));
  useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => api.searchUsers(q).then(setHits).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  const apply = async () => {
    if (!ask) return;
    try {
      await api.setAdmin(ask.user.id, ask.on);
      app.notify(ask.on ? `${ask.user.username} ist jetzt Admin.` : `${ask.user.username} ist kein Admin mehr.`, 'success');
      if (ask.user.id === app.user?.id) {
        app.setUser({ ...app.user, isAdmin: ask.on });
        if (!ask.on) app.pop();
      }
      setAsk(null);
      setQ('');
      load();
    } catch (e) {
      app.notify((e as Error).message, 'error');
      setAsk(null);
    }
  };

  const isAdmin = (id: string) => admins?.some((a) => a.id === id);
  return (
    <div className="col" style={{ gap: 'var(--space-3)' }}>
      <span className="cap">Admins</span>
      <p className="foot" style={{ margin: 0 }}>Admins prüfen Vorschläge, bearbeiten Bäder und können weitere Admins ernennen.</p>
      {!admins ? <Spinner /> : (
        <div className="list">
          {admins.map((a) => (
            <div key={a.id} className="li">
              <Avatar name={a.username} size={36} />
              <span className="grow">{a.username}{a.id === app.user?.id && <span className="foot"> · du</span>}</span>
              <button className="btn btn-plain pr" style={{ padding: '0 8px', color: 'var(--lane-ink)' }} onClick={() => setAsk({ user: a, on: false })}>Entfernen</button>
            </div>
          ))}
        </div>
      )}
      <div className="field">
        <label className="label" htmlFor="adm-q">Admin hinzufügen</label>
        <input className="input" id="adm-q" type="search" autoComplete="off" placeholder="Benutzername suchen" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {hits.length > 0 && q.trim().length >= 2 && (
        <div className="list">
          {hits.map((h) => (
            <div key={h.id} className="li">
              <Avatar name={h.username} size={36} />
              <span className="grow" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{h.username}</span>
              {isAdmin(h.id)
                ? <span className="pill"><Icon name="shield" className="sm" />Admin</span>
                : <button className="btn btn-plain pr" style={{ minHeight: 38, padding: '0 8px', whiteSpace: 'nowrap' }} onClick={() => setAsk({ user: h, on: true })}><Icon name="shield" className="sm" />Ernennen</button>}
            </div>
          ))}
        </div>
      )}
      {ask && (
        <Confirm
          text={ask.on
            ? `${ask.user.username} wird Admin und kann dann Bäder bearbeiten, Vorschläge genehmigen und weitere Admins ernennen.`
            : ask.user.id === app.user?.id
              ? 'Du gibst deine Admin-Rechte ab. Zurück bekommst du sie nur von einem anderen Admin.'
              : `${ask.user.username} verliert die Admin-Rechte.`}
          action={ask.on ? 'Zum Admin machen' : 'Admin-Rechte entziehen'}
          icon="shield"
          onConfirm={apply}
          onCancel={() => setAsk(null)}
        />
      )}
    </div>
  );
}
