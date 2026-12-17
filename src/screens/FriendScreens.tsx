import { useEffect, useRef, useState } from 'react';
import { REACTIONS, REPORT_REASONS, api, type FeedItem, type Friends, type PublicProfile, type Reaction } from '../api';
import { Icon } from '../components/Icon';
import { Avatar, Empty, LargeTitle, MiniStars, Sheet, Spinner, place } from '../components/ui';
import { ago } from '../lib/format';
import { useApp } from '../state/app';
import { ProfileButton } from './CollectionScreens';
import { PushHint } from '../components/PushSwitch';

/** Freunde: Anfragen, Neuigkeiten mit Reaktionen, Rangliste nur unter Freunden, Freund finden. */
export function FriendsScreen() {
  const app = useApp();
  const [data, setData] = useState<{ fr: Friends; feed: FeedItem[]; feedFailed?: boolean } | null>(null);
  const [error, setError] = useState(false);
  const [report, setReport] = useState<string | null>(null);

  // Freunde und Neuigkeiten getrennt: Klemmt der Feed, bleiben Suche und Freundesliste nutzbar
  const reload = () =>
    Promise.allSettled([api.friends(), api.feed()]).then(([fr, feed]) => {
      if (fr.status === 'rejected') {
        console.error('Freunde laden', fr.reason);
        setError(true);
        return;
      }
      if (feed.status === 'rejected') console.error('Neuigkeiten laden', feed.reason);
      setData({ fr: fr.value, feed: feed.status === 'fulfilled' ? feed.value : [], feedFailed: feed.status === 'rejected' });
      setError(false);
    });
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
          {error ? (
            <>
              <Empty icon="alert">Deine Freundesliste konnte gerade nicht geladen werden.</Empty>
              <button className="btn btn-tinted btn-block" onClick={reload}>Erneut versuchen</button>
              {/* Suchen und Einladen geht trotzdem */}
              <FindFriends fr={{ friends: [], incoming: [], outgoing: [] }} onChange={reload} />
            </>
          ) : <Spinner />}
        </div>
      </main>
    );
  }
  const { fr, feed, feedFailed } = data;
  const board = [...fr.friends.map((f) => ({ n: f.username, v: f.bathCount, me: false })), { n: `${app.user?.username} (du)`, v: app.stats.baths, me: true }].sort((a, b) => b.v - a.v);

  return (
    <main>
      <div className="wrap">
        <LargeTitle title="Freunde" right={<ProfileButton />} />
        <PushHint />
        <FindFriends fr={fr} onChange={reload} />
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
          {feedFailed ? (
            <Empty icon="alert">Neuigkeiten konnten gerade nicht geladen werden.</Empty>
          ) : feed.length ? (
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
            <Empty icon="friends">{fr.friends.length ? 'Deine Freunde waren noch nicht schwimmen.' : 'Noch keine Freunde. Such oben nach einem Namen oder teil deinen Link.'}</Empty>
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

/** Von einem Einladungslink (?open=add:<name>): wird beim Öffnen des Freunde-Tabs angeboten */
let pendingAdd: string | null = null;
export function offerFriend(username: string) {
  pendingAdd = username;
}

export function inviteLink(username: string) {
  return `${location.origin}${location.pathname}?open=add:${encodeURIComponent(username)}`;
}

/** Freunde finden: Suche beim Tippen, Status je Treffer, Einladungslink teilen */
function FindFriends({ fr, onChange }: { fr: Friends; onChange: () => void }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PublicProfile[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [offer, setOffer] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (pendingAdd && pendingAdd.toLowerCase() !== app.user?.username.toLowerCase()) setOffer(pendingAdd);
    pendingAdd = null;
  }, [app.version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = q.trim();
    if (v.length < 2) return setHits(null);
    const n = ++seq.current;
    const t = setTimeout(() => {
      api.searchUsers(v).then((r) => n === seq.current && setHits(r)).catch(() => n === seq.current && setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const status = (id: string) =>
    fr.friends.some((f) => f.id === id) ? 'Befreundet' : fr.outgoing.some((f) => f.id === id) ? 'Angefragt' : fr.incoming.some((f) => f.id === id) ? 'fragt dich' : null;

  const add = async (username: string) => {
    setBusy(username);
    try {
      const r = await api.requestFriend(username);
      app.notify(r === 'accepted' ? `Ihr seid jetzt befreundet, ${username} und du` : `Anfrage an „${username}“ gesendet`, 'success');
      onChange();
    } catch (e) {
      app.notify((e as Error).message, 'error');
    } finally {
      setBusy(null);
      setOffer(null);
    }
  };

  const share = async () => {
    const url = inviteLink(app.user!.username);
    const text = `Sammel mit mir Schwimmbäder in Bahnfrei – ich bin „${app.user!.username}“.`;
    try {
      if (navigator.share) await navigator.share({ title: 'Bahnfrei', text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        app.notify('Link kopiert', 'success');
      }
    } catch {
      /* Teilen abgebrochen */
    }
  };

  return (
    <div className="section" style={{ marginTop: 0 }}>
      <span className="cap">Freunde finden</span>
      <div className="card find">
        <label className="find-input">
          <Icon name="search" className="sm" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Benutzername suchen" autoComplete="off"
            autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="Benutzername suchen" enterKeyHint="search" />
        </label>
        {hits && (
          hits.length ? (
            <div className="list">
              {hits.map((h) => {
                const st = status(h.id);
                return (
                  <div key={h.id} className="li" style={{ cursor: 'default' }}>
                    <Avatar name={h.username} />
                    <span className="grow t">{h.username}</span>
                    {st && st !== 'fragt dich' ? (
                      <span className="foot">{st}</span>
                    ) : (
                      <button className="btn btn-tinted pr" style={{ minHeight: 36, fontSize: 15 }} disabled={busy === h.username} onClick={() => add(h.username)}>
                        {st ? 'Annehmen' : 'Hinzufügen'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="sub" style={{ margin: 0 }}>Niemand gefunden. Teil deinen Link – dann findet ihr euch sofort.</p>
          )
        )}
        <button className="btn btn-secondary" onClick={share}><Icon name="share" className="sm" /> Einladungslink teilen</button>
      </div>
      <p className="foot" style={{ margin: "0 0 20px" }}>Freundschaften sind immer gegenseitig. Nicht-Freunde sehen nur deinen Namen.</p>
      {offer && (
        <Sheet label="Freund hinzufügen" onClose={() => setOffer(null)}>
          <div className="row" style={{ gap: 'var(--space-3)' }}>
            <Avatar name={offer} />
            <h2 className="title-2" style={{ margin: 0 }}>{offer}</h2>
          </div>
          <p className="sub" style={{ margin: 0 }}>{offer} hat dich zu Bahnfrei eingeladen. Als Freunde seht ihr gegenseitig eure Check-ins und Bäder.</p>
          <button className="btn btn-primary" disabled={!!busy} onClick={() => add(offer)}>Als Freund hinzufügen</button>
          <button className="btn btn-plain" onClick={() => setOffer(null)}>Nicht jetzt</button>
        </Sheet>
      )}
    </div>
  );
}
