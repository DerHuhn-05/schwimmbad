import { useEffect, useState, type FormEvent } from 'react';
import { REACTIONS, REPORT_REASONS, api, type FeedItem, type Friends, type Reaction } from '../api';
import { Icon } from '../components/Icon';
import { Avatar, Empty, LargeTitle, MiniStars, Sheet, Spinner, place } from '../components/ui';
import { ago } from '../lib/format';
import { useApp } from '../state/app';
import { ProfileButton } from './CollectionScreens';
import { PushHint } from '../components/PushSwitch';

/** Freunde: Anfragen, Neuigkeiten mit Reaktionen, Rangliste nur unter Freunden, Freund finden. */
export function FriendsScreen() {
  const app = useApp();
  const [data, setData] = useState<{ fr: Friends; feed: FeedItem[] } | null>(null);
  const [error, setError] = useState(false);
  const [name, setName] = useState('');
  const [report, setReport] = useState<string | null>(null);

  const reload = () =>
    Promise.all([api.friends(), api.feed()])
      .then(([fr, feed]) => {
        setData({ fr, feed });
        setError(false);
      })
      .catch(() => setError(true));
  useEffect(() => {
    reload();
  }, [app.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const respond = async (id: string, accept: boolean) => {
    try {
      await api.respondFriend(id, accept);
      if (accept) app.notify('Ihr seid jetzt befreundet', 'success');
      reload();
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };

  const request = async (e: FormEvent) => {
    e.preventDefault();
    const v = name.trim();
    if (!v) return;
    try {
      await api.requestFriend(v);
      app.notify(`Anfrage an „${v}“ gesendet`, 'success');
      setName('');
      reload();
    } catch (err) {
      app.notify((err as Error).message, 'error');
    }
  };

  const react = (f: FeedItem, e: Reaction) => {
    const next = f.mine === e ? null : e;
    const reactions = { ...f.reactions };
    if (f.mine) reactions[f.mine] = (reactions[f.mine] ?? 1) - 1;
    if (next) reactions[next] = (reactions[next] ?? 0) + 1;
    setData((d) => d && { ...d, feed: d.feed.map((x) => (x.id === f.id ? { ...x, mine: next, reactions } : x)) });
    api.react(f.id, next).catch(() => app.notify('Reaktion nicht gespeichert.', 'error'));
  };

  if (!data) {
    return (
      <main>
        <div className="wrap">
          <LargeTitle title="Freunde" right={<ProfileButton />} />
          {error ? <Empty icon="alert">Freunde konnten nicht geladen werden. Prüf deine Verbindung.</Empty> : <Spinner />}
        </div>
      </main>
    );
  }
  const { fr, feed } = data;
  const board = [...fr.friends.map((f) => ({ n: f.username, v: f.bathCount, me: false })), { n: `${app.user?.username} (du)`, v: app.stats.baths, me: true }].sort((a, b) => b.v - a.v);

  return (
    <main>
      <div className="wrap">
        <LargeTitle title="Freunde" right={<ProfileButton />} />
        <PushHint />
        {fr.incoming.length > 0 && (
          <div className="section" style={{ marginTop: 0 }}>
            <span className="cap">Anfragen</span>
            <div className="list">
              {fr.incoming.map((r) => (
                <div key={r.id} className="col" style={{ padding: 'var(--space-3) var(--space-4)' }}>
                  <div className="row" style={{ gap: 'var(--space-3)' }}>
                    <Avatar name={r.username} />
                    <span className="grow">
                      <span className="t" style={{ display: 'block', fontWeight: 600 }}>{r.username}</span>
                      <span className="sub">möchte mit dir befreundet sein</span>
                    </span>
                  </div>
                  <div className="row">
                    <button className="btn btn-secondary pr" style={{ minHeight: 40, flex: 1, fontSize: 15 }} onClick={() => respond(r.id, true)}>Annehmen</button>
                    <button className="btn btn-plain pr" style={{ minHeight: 40, flex: 1, fontSize: 15 }} onClick={() => respond(r.id, false)}>Ablehnen</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="section">
          <span className="cap">Neuigkeiten</span>
          {feed.length ? (
            <div className="col">
              {feed.map((f) => (
                <article key={f.id} className="card feed-item">
                  <div className="row" style={{ gap: 'var(--space-3)' }}>
                    <Avatar name={f.user.username} />
                    <span className="foot">{ago(f.at)}</span>
                  </div>
                  <div>
                    <span className="headline">{f.user.username}</span> hat eingecheckt im{' '}
                    <button className="headline link" onClick={() => app.push({ kind: 'bath', id: f.bath.id })}>{f.bath.name}</button>
                  </div>
                  <div className="row sub">{place(f.bath)} · <MiniStars value={f.overall} /></div>
                  {f.note && <p style={{ margin: 0, fontSize: 15, lineHeight: '20px' }}>{f.note}</p>}
                  {f.photos.some((p) => p.url) && (
                    <div className="photos">
                      {f.photos.filter((p) => p.url).map((p) => (
                        <div className="thumb-x" key={p.id}>
                          <img src={p.url} alt="Foto vom Bad" loading="lazy" />
                          <button type="button" onClick={() => setReport(p.id)} aria-label="Foto melden"><Icon name="alert" className="sm" /></button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="react">
                    {REACTIONS.map((e) => (
                      <button key={e} aria-pressed={f.mine === e} aria-label={`Reaktion ${e}`} onClick={() => react(f, e)}>
                        {e}
                        <span className="tabnum foot">{f.reactions[e] || ''}</span>
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Empty icon="friends">{fr.friends.length ? 'Deine Freunde waren noch nicht schwimmen.' : 'Noch keine Freunde. Such unten nach einem Benutzernamen.'}</Empty>
          )}
        </div>

        {fr.friends.length > 0 && (
          <div className="section">
            <span className="cap">Rangliste unter Freunden · Bäder</span>
            <div className="list">
              {board.map((x, i) => (
                <div key={x.n} className="li" style={{ cursor: 'default', background: x.me ? 'var(--surface-water)' : undefined }}>
                  <span className="tabnum headline" style={{ width: 20 }}>{i + 1}</span>
                  <span className="grow t">{x.n}</span>
                  <b className="tabnum">{x.v}</b>
                </div>
              ))}
            </div>
            <p className="foot" style={{ margin: 0 }}>Keine öffentliche Bestenliste – Profile sind privat.</p>
          </div>
        )}

        {fr.outgoing.length > 0 && (
          <div className="section">
            <span className="cap">Gesendete Anfragen</span>
            <div className="list">
              {fr.outgoing.map((r) => (
                <div key={r.id} className="li" style={{ cursor: 'default' }}>
                  <Avatar name={r.username} />
                  <span className="grow t">{r.username}</span>
                  <span className="foot">wartet</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="section">
          <span className="cap">Freund finden</span>
          <form className="row" onSubmit={request}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Benutzername" autoComplete="off" autoCapitalize="off" aria-label="Benutzername" />
            <button className="btn btn-tinted pr" disabled={!name.trim()}>Anfragen</button>
          </form>
          <p className="foot" style={{ margin: 0 }}>Freundschaften sind immer gegenseitig. Nicht-Freunde sehen nur Profilbild und Namen.</p>
        </div>
      </div>
      {report && (
        <Sheet label="Foto melden" onClose={() => setReport(null)}>
          <h2 className="title-2">Foto melden</h2>
          <p className="sub" style={{ margin: 0 }}>Bei „Person erkennbar“ oder „Kind im Bild“ blenden wir das Foto sofort aus, bis es geprüft ist.</p>
          <div className="list">
            {REPORT_REASONS.map(([k, l]) => (
              <button key={k} className="li" onClick={async () => {
                await api.reportPhoto(report, k).catch(() => {});
                setReport(null);
                app.notify('Danke. Wir sehen uns das an.');
                reload();
              }}>
                <span className="grow">{l}</span>
                <Icon name="chev" className="chev" />
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </main>
  );
}
