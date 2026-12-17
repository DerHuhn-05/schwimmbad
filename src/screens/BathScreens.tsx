import { useEffect, useState } from 'react';
import { BATH_TYPES, MAIN_TYPES, api, type Bath, type BathCover, type BathDetail, type BathType, type SuggestionKind } from '../api';
import { Icon } from '../components/Icon';
import { Avatar, BathMeta, Chips, Empty, MiniStars, Page, PoolArt, Sheet, Spinner, TypeIcon } from '../components/ui';
import { countryName, fmtDate, fmtTime, nf } from '../lib/format';
import { distanceM } from '../lib/geo';
import { shrinkPhoto } from '../lib/image';
import { useApp } from '../state/app';

/** Bad-Seite: Durchschnittswerte von dir und deinen Freunden, Ausstattung, Freunde, eigene Besuche, Daten verbessern. */
/** Titelbild des Bads: alle sehen es, jeder kann es ersetzen. Ohne Bild die Becken-Illustration. */
function BathCoverCard({ bath }: { bath: Bath }) {
  const app = useApp();
  const [cover, setCover] = useState<BathCover | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let live = true;
    setCover(undefined);
    api.bathCover(bath.id).then((c) => live && setCover(c)).catch(() => live && setCover(null));
    return () => { live = false; };
  }, [bath.id, app.version]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setAsking(false);
    setBusy(true);
    try {
      setCover(await api.setBathCover(bath.id, await shrinkPhoto(file)));
      app.notify('Titelbild gespeichert');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api.removeBathCover(bath.id);
      setCover(null);
      app.notify('Titelbild entfernt');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bath-cover">
      {cover ? (
        <div className="card flat cover-img" style={{ marginTop: 'var(--space-4)' }}>
          <img src={cover.url} alt={`Titelbild von ${bath.name}`} onError={() => setCover(null)} />
          {cover.by && <span className="cover-by">Foto: {cover.by}</span>}
        </div>
      ) : (
        <PoolArt bath={bath} />
      )}
      {cover !== undefined && !asking && (
        <div className="cover-actions">
          <button className={`cover-btn pr${busy ? ' busy' : ''}`} onClick={() => setAsking(true)} disabled={busy}>
            <Icon name="camera" className="sm" />
            {busy ? 'Speichert …' : cover ? 'Ändern' : 'Bild hinzufügen'}
          </button>
          {cover && !busy && (
            <button className="cover-btn pr" onClick={remove} aria-label="Titelbild entfernen"><Icon name="trash" className="sm" /></button>
          )}
        </div>
      )}
      {asking && (
        <div className="card flat col cover-ask">
          <p style={{ margin: 0 }}><b>Alle sehen dieses Bild</b> als Titelbild von {bath.name}. Bitte nur das Bad zeigen – keine Personen.</p>
          <label className="btn btn-primary btn-block pr">
            <input type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            <Icon name="camera" />
            Foto wählen
          </label>
          <button className="btn btn-plain btn-block pr" onClick={() => setAsking(false)}>Abbrechen</button>
        </div>
      )}
    </div>
  );
}

export function BathPage({ id }: { id: string }) {
  const app = useApp();
  const [b, setB] = useState<BathDetail | null | undefined>(undefined);
  const [suggest, setSuggest] = useState<SuggestionKind | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    api.bath(id).then((d) => {
      setB(d);
      if (d) app.remember([d]);
    }).catch((e) => {
      setB(null);
      app.notify(e.message, 'error');
    });
  }, [id, app.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const saved = app.bookmarks.includes(id);
  const toggle = async () => {
    try {
      const added = await api.toggleBookmark(id);
      app.setBookmarks(added ? [...app.bookmarks, id] : app.bookmarks.filter((x) => x !== id));
      app.notify(added ? 'Auf die Merkliste gesetzt' : 'Von der Merkliste entfernt');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };
  const bookmark = (
    <button className="icon-btn pr" onClick={toggle} aria-pressed={saved} aria-label={saved ? 'Von der Merkliste entfernen' : 'Merken'} style={{ color: saved ? 'var(--pool-ink)' : 'var(--ink)' }}>
      <Icon name="bookmark" filled={saved} />
    </button>
  );

  if (b === undefined) return <Page onBack={app.pop} title="Bad"><Spinner /></Page>;
  if (b === null) return <Page onBack={app.pop} title="Bad"><Empty icon="alert">Dieses Bad gibt es nicht mehr.</Empty></Page>;

  const mine = app.checkins.filter((c) => c.bath.id === id);
  const st = b.stats;
  return (
    <Page onBack={app.pop} title={b.name} right={bookmark}>
      <div className="col" style={{ gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
        <BathMeta bath={b} distance={app.location.pos ? distanceM(app.location.pos, b) : null} />
        <h1 className="title-1">{b.name}</h1>
        <span className="sub">{[...new Set([b.city, b.region, countryName(b.countryCode)].filter(Boolean))].join(', ')}</span>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {b.seasonal && <span className="pill"><Icon name="sun" className="sm" />Saisonal geöffnet</span>}
          {b.access && <span className="pill"><Icon name="lock" className="sm" />{b.access}</span>}
          {b.status === 'seasonal_closed' && <span className="pill"><Icon name="calendar" className="sm" />Gerade saisonal geschlossen</span>}
          {mine.length > 0 && <span className="pill" style={{ color: 'var(--success)' }}><Icon name="check" className="sm" />{mine.length}× besucht</span>}
        </div>
      </div>
      <BathCoverCard bath={b} />

      <div className="section">
        <div className="section-h"><span className="cap">Bewertungen</span>{st.n > 0 && <span className="foot">aus {nf(st.n)} Check-ins von dir und deinen Freunden</span>}</div>
        {st.n > 0 ? (
          <div className="card col">
            <div className="row" style={{ gap: 'var(--space-3)' }}>
              <b className="disp tabnum" style={{ fontSize: 34, lineHeight: '38px', fontWeight: 800 }}>{nf(st.overall, 1)}</b>
              <div className="col" style={{ gap: 2 }}><MiniStars value={st.overall} /><span className="foot">Gesamteindruck</span></div>
            </div>
            <div className="kv">
              {[['Sauberkeit', st.clean] as const, ...Object.entries(st.opt)].map(([k, v]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <span>{k}</span>
                  <span className="row" style={{ gap: 'var(--space-2)' }}>
                    <span className="bar" style={{ width: 96 }}><span style={{ width: `${(v / 5) * 100}%` }} /></span>
                    <span className="tabnum foot" style={{ width: 24 }}>{nf(v, 1)}</span>
                  </span>
                </div>
              ))}
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              {st.temp && <span className="pill"><Icon name="temp" className="sm" />meist {st.temp}</span>}
              {st.crowd && <span className="pill"><Icon name="friends" className="sm" />meist {st.crowd}</span>}
            </div>
          </div>
        ) : (
          <p className="sub" style={{ margin: 0 }}>Noch keine Bewertungen von dir oder deinen Freunden. Wer zuerst eincheckt, bekommt vielleicht das Pionier-Badge.</p>
        )}
      </div>

      {b.features.length > 0 && (
        <div className="section">
          <span className="cap">Ausstattung</span>
          <div className="chips">{b.features.map((x) => <span key={x} className="chip" style={{ cursor: 'default' }}>{x}</span>)}</div>
        </div>
      )}

      <div className="section">
        <span className="cap">Freunde, die hier waren</span>
        {b.friends.length ? (
          <div className="list">
            {b.friends.map((f) => <div key={f.id} className="li" style={{ cursor: 'default' }}><Avatar name={f.username} /><span className="grow t">{f.username}</span></div>)}
          </div>
        ) : (
          <p className="sub" style={{ margin: 0 }}>Noch niemand aus deinem Freundeskreis.</p>
        )}
      </div>

      {mine.length > 0 && (
        <div className="section">
          <span className="cap">Deine Besuche</span>
          <div className="list">
            {mine.map((c) => (
              <div key={c.id} className="li" style={{ cursor: 'default' }}>
                <span className="grow">
                  <span className="t" style={{ display: 'block' }}>{fmtDate(c.at)}, {fmtTime(c.at)}</span>
                  <span className="sub">{c.req.temp} · {c.req.crowd}{c.meters > 0 && ` · ${nf(c.meters)} m`}</span>
                </span>
                <MiniStars value={c.req.overall} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="section">
        <span className="cap">{app.user?.isAdmin ? 'Daten bearbeiten' : 'Daten stimmen nicht?'}</span>
        <div className="list">
          {app.user?.isAdmin && (
            <button className="li" onClick={() => setEditing(true)}><Icon name="shield" /><span className="grow">Bad bearbeiten (Admin)</span><Icon name="chev" className="chev" /></button>
          )}
          <button className="li" onClick={() => setSuggest('change')}><Icon name="pen" /><span className="grow">Änderung vorschlagen</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => setSuggest('seasonal_closed')}><Icon name="calendar" /><span className="grow">Als saisonal geschlossen melden</span><Icon name="chev" className="chev" /></button>
          <button className="li" onClick={() => setSuggest('closed')} style={{ color: 'var(--lane-ink)' }}><Icon name="alert" /><span className="grow">Als dauerhaft geschlossen melden</span></button>
        </div>
        <p className="foot" style={{ margin: 0 }}>Bad-Daten © OpenStreetMap-Mitwirkende (ODbL)</p>
      </div>
      {suggest && <SuggestSheet bath={b} kind={suggest} onClose={() => setSuggest(null)} />}
      {editing && <EditBathSheet bath={b} onClose={() => setEditing(false)} />}
    </Page>
  );
}

const STATUS: [Bath['status'], string][] = [['open', 'Geöffnet'], ['seasonal_closed', 'Saisonal geschlossen'], ['closed', 'Dauerhaft geschlossen']];

/** Nur für Admins: Bad direkt ändern, ohne Vorschlag. */
function EditBathSheet({ bath, onClose }: { bath: Bath; onClose: () => void }) {
  const app = useApp();
  const [name, setName] = useState(bath.name);
  const [type, setType] = useState<BathType>(bath.type);
  const [city, setCity] = useState(bath.city);
  const [access, setAccess] = useState(bath.access ?? '');
  const [seasonal, setSeasonal] = useState(bath.seasonal);
  const [status, setStatus] = useState(bath.status);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return app.notify('Der Name darf nicht leer sein.', 'error');
    setBusy(true);
    try {
      await api.updateBath(bath.id, { name, type, city, access, seasonal, status });
      app.notify('Gespeichert', 'success');
      app.bump();
      onClose();
    } catch (e) {
      app.notify((e as Error).message, 'error');
      setBusy(false);
    }
  };
  const labels = STATUS.map(([, l]) => l);
  return (
    <Sheet label="Bad bearbeiten" onClose={onClose} foot={<button className="btn btn-secondary btn-block pr" disabled={busy} onClick={save}>{busy ? 'Speichert …' : 'Speichern'}</button>}>
      <h2 className="title-2">Bad bearbeiten</h2>
      <div className="field">
        <label className="label" htmlFor="e-n">Name</label>
        <input className="input" id="e-n" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <div className="label">Badtyp</div>
        <TypeChips value={type} onChange={setType} />
      </div>
      <div className="field">
        <label className="label" htmlFor="e-c">Ort</label>
        <input className="input" id="e-c" value={city} onChange={(e) => setCity(e.target.value)} />
      </div>
      <div className="field">
        <label className="label" htmlFor="e-a">Zugang</label>
        <input className="input" id="e-a" value={access} placeholder="z. B. Nur für Vereinsmitglieder (leer = öffentlich)" onChange={(e) => setAccess(e.target.value)} />
      </div>
      <div className="field">
        <div className="label">Status</div>
        <Chips label="Status" options={labels} value={STATUS.find(([k]) => k === status)![1]} onChange={(l) => setStatus(STATUS[labels.indexOf(l)][0])} />
      </div>
      <div className="list">
        <label className="li">
          <span className="grow">Saisonal geöffnet</span>
          <input type="checkbox" className="toggle" checked={seasonal} onChange={(e) => setSeasonal(e.target.checked)} />
        </label>
      </div>
    </Sheet>
  );
}

const KIND_TITLE: Record<SuggestionKind, string> = {
  new_bath: 'Bad vorschlagen',
  change: 'Änderung vorschlagen',
  seasonal_closed: 'Als saisonal geschlossen melden',
  closed: 'Als dauerhaft geschlossen melden',
};

function SuggestSheet({ bath, kind, onClose }: { bath: Bath; kind: SuggestionKind; onClose: () => void }) {
  const app = useApp();
  const [name, setName] = useState(bath.name);
  const [type, setType] = useState<BathType>(bath.type);
  const [note, setNote] = useState('');
  const send = async () => {
    try {
      await api.suggest(kind, bath.id, kind === 'change' ? { name, type, note } : { note });
      onClose();
      app.notify('Danke! Dein Vorschlag liegt jetzt in der Prüf-Warteschlange.', 'success');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };
  return (
    <Sheet label={KIND_TITLE[kind]} onClose={onClose} foot={<button className="btn btn-secondary btn-block pr" onClick={send}>Vorschlag senden</button>}>
      <h2 className="title-2">{KIND_TITLE[kind]}</h2>
      <p className="sub" style={{ margin: 0 }}>{bath.name}{bath.city && `, ${bath.city}`}</p>
      {kind === 'change' && (
        <>
          <div className="field">
            <label className="label" htmlFor="s-n">Name</label>
            <input className="input" id="s-n" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <div className="label">Badtyp</div>
            <TypeChips value={type} onChange={setType} />
          </div>
        </>
      )}
      <div className="field">
        <label className="label" htmlFor="s-x">Anmerkung</label>
        <textarea className="input" id="s-x" maxLength={500} placeholder="Was ist dir aufgefallen?" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="foot" style={{ margin: 0 }}>Ein Admin prüft jeden Vorschlag. Angenommene Vorschläge zählen für das Badge „Kartograf“.</p>
    </Sheet>
  );
}

function TypeChips({ value, onChange }: { value: BathType | null; onChange: (t: BathType) => void }) {
  const names = MAIN_TYPES.map((t) => BATH_TYPES[t].name);
  return <Chips label="Badtyp" options={names} value={value ? BATH_TYPES[value].name : null} onChange={(n) => onChange(MAIN_TYPES[names.indexOf(n)])} />;
}

/** Suche nach Name oder Stadt. */
export function SearchPage() {
  const app = useApp();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Bath[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setRes(null);
    const t = setTimeout(() => api.searchBaths(q).then((r) => (setRes(r), app.remember(r))).catch(() => setRes([])), 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Page onBack={app.pop} title="Bad suchen">
      <h1 className="title-1" style={{ marginTop: 'var(--space-3)' }}>Bad suchen</h1>
      <div className="col" style={{ marginTop: 'var(--space-4)' }}>
        <input className="input" type="search" placeholder="Name oder Stadt" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Bad suchen" />
        {res && (
          <div className="list">
            {res.length === 0 && <p className="sub" style={{ padding: 16, margin: 0 }}>Nichts gefunden.</p>}
            {res.map((b) => (
              <button key={b.id} className="li" onClick={() => app.push({ kind: 'bath', id: b.id })}>
                <TypeIcon bath={b} />
                <span className="grow"><span className="t" style={{ display: 'block' }}>{b.name}</span><BathMeta bath={b} /></span>
                <Icon name="chev" className="chev" />
              </button>
            ))}
          </div>
        )}
        <p className="foot" style={{ margin: 0 }}>
          Dein Bad fehlt? <button className="link" onClick={() => app.push({ kind: 'addBath', name: q })}>Bad vorschlagen</button>
        </p>
      </div>
    </Page>
  );
}

/** Neues Bad vorschlagen – mit „Meintest du …?“, damit keine Doppelten entstehen. */
export function AddBathPage({ name: initial = '' }: { name?: string }) {
  const app = useApp();
  const [name, setName] = useState(initial);
  const [city, setCity] = useState('');
  const [type, setType] = useState<BathType | null>(null);
  const [dupes, setDupes] = useState<Bath[]>([]);
  useEffect(() => {
    if (name.trim().length < 3) return setDupes([]);
    const t = setTimeout(() => api.searchBaths(name).then((r) => setDupes(r.slice(0, 4))).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [name]);
  const pos = app.location.pos;
  const send = async () => {
    try {
      await api.suggest('new_bath', null, { name: name.trim(), city: city.trim(), type, point: pos ? { lat: pos.lat, lng: pos.lon } : null });
      app.pop();
      app.notify('Danke! Wir prüfen deinen Vorschlag.', 'success');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };
  return (
    <Page onBack={app.pop} title="Bad vorschlagen">
      <h1 className="title-1" style={{ marginTop: 'var(--space-3)' }}>Bad vorschlagen</h1>
      <div className="col" style={{ marginTop: 'var(--space-4)', gap: 'var(--space-4)' }}>
        <div className="field">
          <label className="label" htmlFor="a-n">Name</label>
          <input className="input" id="a-n" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Stadtbad Mitte" />
        </div>
        {dupes.length > 0 && (
          <div className="list">
            <p className="cap" style={{ padding: 'var(--space-3) var(--space-4) 0', margin: 0 }}>Meintest du …?</p>
            {dupes.map((b) => (
              <button key={b.id} className="li" onClick={() => app.push({ kind: 'bath', id: b.id })}>
                <span className="grow"><span className="t" style={{ display: 'block' }}>{b.name}</span><span className="sub">{b.city}</span></span>
                <Icon name="chev" className="chev" />
              </button>
            ))}
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="a-c">Stadt</label>
          <input className="input" id="a-c" value={city} onChange={(e) => setCity(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">Badtyp</div>
          <TypeChips value={type} onChange={setType} />
        </div>
        <p className="foot" style={{ margin: 0 }}>
          {pos ? `Wir speichern dazu den Punkt, an dem du gerade bist (± ${nf(app.location.accuracy ?? 0)} m) – nur für diesen Vorschlag.` : 'Tipp: Ist dein Standort freigegeben, können wir das Bad genau einzeichnen.'}
        </p>
        <button className="btn btn-secondary btn-block pr" disabled={!name.trim()} onClick={send}>Vorschlag senden</button>
      </div>
    </Page>
  );
}
