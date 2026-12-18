import { useEffect, useRef, useState } from 'react';
import { ACTIVITIES, ApiError, CROWDS, FEATURES, OPT_RATINGS, TEMPS, api, type Bath, type CheckIn, type NearbyBath, type Photo, type Rating, type RequiredRating } from '../api';
import { Icon } from '../components/Icon';
import { Medal } from '../components/Medal';
import { BathMeta, Chips, Lane, Sheet, Stars, TypeIcon } from '../components/ui';
import { newBadges, stats } from '../lib/badges';
import { countryName, fmtCountdown, fmtDist, fmtTime, nf } from '../lib/format';
import { shrinkPhoto } from '../lib/image';
import { LOCK_MINUTES, MAX_ACCURACY_M, MAX_PHOTOS, NOTE_MAX, RADIUS_M, REFUSAL_TEXT, UNDO_MINUTES, isDeclined, sameBathUntil } from '../lib/rules';
import { useApp, useNow, type Flow } from '../state/app';

/** Automatisch prüfen höchstens so oft (neue Standorte kommen im Sekundentakt) */
const AUTO_EVERY_MS = 60_000;

/**
 * Check-in: Beim Öffnen der App eine einzige Frage „Bist du gerade hier?“.
 * Automatisch (neuer Standort) nur, wenn ein Bad passt; per Knopf mit Erklärung, warum es nicht geht.
 */
export function CheckInFlow() {
  const app = useApp();
  const lastAuto = useRef(0);
  const running = useRef(false);

  const run = async (manual: boolean) => {
    const pos = app.location.pos;
    if (!pos || running.current) return;
    running.current = true;
    try {
      if ((app.location.accuracy ?? 9999) > MAX_ACCURACY_M) return manual && app.setFlow({ k: 'accuracy' });
      let hits = await api.nearby(pos);
      app.remember(hits);
      hits = hits.filter((b) => manual || !isDeclined(app.declined, b.id, pos));
      if (!hits.length) {
        if (manual) app.setFlow({ k: 'none', nearest: await api.nearest(pos).catch(() => null) });
        return;
      }
      if (app.lockedUntil && app.lockedUntil > Date.now()) return manual && app.setFlow({ k: 'lock' });
      if (hits.length > 1) return app.setFlow({ k: 'pick', baths: hits });
      ask(hits[0], manual);
    } catch (e) {
      if (manual) {
        app.setFlow(null);
        app.notify((e as Error).message, 'error');
      }
    } finally {
      running.current = false;
    }
  };

  const ask = (bath: NearbyBath, manual = true) => {
    const until = sameBathUntil(app.checkins, bath.id);
    if (until) return manual ? app.setFlow({ k: 'same', bath, until }) : app.setFlow(null);
    app.setFlow({ k: 'ask', bath });
  };

  // Neuer Standort: still prüfen, ob man in einem Bad ist
  useEffect(() => {
    if (!app.user || !app.location.pos || app.flow || Date.now() - lastAuto.current < AUTO_EVERY_MS) return;
    lastAuto.current = Date.now();
    run(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.location.fix]);

  // Knopf „Einchecken“: Standort holen, dann prüfen
  useEffect(() => {
    if (app.flow?.k !== 'locating') return;
    const s = app.location.status;
    if (s === 'denied') app.setFlow({ k: 'denied' });
    else if (app.location.pos) run(true);
    else if (s === 'off') app.requestLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.flow?.k, app.location.fix, app.location.status]);

  const f = app.flow;
  if (!f) return null;
  const close = () => app.setFlow(null);

  switch (f.k) {
    case 'locating':
      return (
        <Sheet label="Standort" onClose={close}>
          <h2 className="title-2">Standort wird bestimmt …</h2>
          <Lane n={8} loading />
          {app.location.status === 'unavailable' && (
            <p className="sub" style={{ margin: 0 }}>Das dauert gerade länger. In Hallen ist GPS oft schwach – geh kurz ans Fenster oder nach draußen.</p>
          )}
        </Sheet>
      );
    case 'denied':
      return (
        <Sheet label="Standort gesperrt" onClose={close}>
          <h2 className="title-2">Standort ist gesperrt</h2>
          <p className="sub" style={{ margin: 0 }}>
            Ohne Standort kein Check-in. Erlaube ihn auf dem iPhone unter Einstellungen › Datenschutz &amp; Sicherheit › Ortungsdienste ›
            Safari-Websites (bzw. Bahnfrei, wenn die App auf dem Home-Bildschirm liegt) und öffne Bahnfrei dann neu.
          </p>
        </Sheet>
      );
    case 'accuracy':
      return (
        <Sheet label="Standort zu ungenau" onClose={close} foot={<button className="btn btn-secondary btn-block pr" onClick={() => (app.requestLocation(), app.setFlow({ k: 'locating' }))}><Icon name="locate" />Standort neu bestimmen</button>}>
          <h2 className="title-2">Standort zu ungenau</h2>
          <p className="sub" style={{ margin: 0 }}>Dein Standort ist auf {nf(app.location.accuracy ?? 0)} m genau. {REFUSAL_TEXT.accuracy}</p>
        </Sheet>
      );
    case 'none':
      return (
        <Sheet label="Kein Bad in der Nähe" onClose={close} foot={<button className="btn btn-tinted btn-block pr" onClick={() => (close(), app.push({ kind: 'addBath' }))}>Fehlt ein Bad? Vorschlagen</button>}>
          <Lane n={10} />
          <h2 className="title-2">Kein Bad in der Nähe</h2>
          <p className="sub" style={{ margin: 0 }}>
            Einchecken geht, wenn du im Bad bist oder höchstens {RADIUS_M} m davon entfernt.
            {f.nearest && <> Das nächste Bad ist <b>{f.nearest.name}</b>{f.nearest.city && ` in ${f.nearest.city}`} ({fmtDist(f.nearest.distance)}).</>}
          </p>
          <p className="foot" style={{ margin: 0 }}>Nachträgliche Check-ins ohne Standort gibt es nicht, damit Sammlung und Badges ihren Wert behalten.</p>
        </Sheet>
      );
    case 'lock':
      return <LockSheet onClose={close} />;
    case 'same':
      return (
        <Sheet label={f.bath.name} onClose={close} foot={<button className="btn btn-plain btn-block pr" onClick={close}>Alles klar</button>}>
          <BathMeta bath={f.bath} distance={f.bath.distance} />
          <h2 className="title-2">{f.bath.name}</h2>
          <p style={{ margin: 0 }}>Hier warst du heute schon. Dasselbe Bad zählt frühestens nach 12 Stunden wieder – ab {fmtTime(f.until)} Uhr.</p>
        </Sheet>
      );
    case 'pick':
      return (
        <Sheet label="Bad auswählen" onClose={close} foot={<button className="btn btn-plain btn-block pr" onClick={() => (app.decline(f.baths.map((b) => b.id)), close())}>Keins davon</button>}>
          <h2 className="title-2">In welchem Bad bist du?</h2>
          <p className="sub" style={{ margin: 0 }}>Hier liegen mehrere Bäder nebeneinander.</p>
          <div className="list">
            {f.baths.map((b) => (
              <button key={b.id} className="li" onClick={() => ask(b)}>
                <TypeIcon bath={b} />
                <span className="grow">
                  <span className="t" style={{ display: 'block' }}>{b.name}</span>
                  <BathMeta bath={b} distance={b.distance} />
                </span>
                <Icon name="chev" className="chev" />
              </button>
            ))}
          </div>
        </Sheet>
      );
    case 'ask':
      return (
        <Sheet
          label="Check-in-Abfrage"
          onClose={close}
          foot={
            <>
              <button className="btn btn-primary btn-block pr" data-autofocus onClick={() => app.setFlow({ k: 'rate', bath: f.bath })}>Ja, einchecken</button>
              <button className="btn btn-plain btn-block pr" onClick={() => (app.decline([f.bath.id]), close(), app.notify('Okay. Hier fragen wir die nächsten 30 Minuten nicht mehr.'))}>Nein</button>
            </>
          }
        >
          <Lane n={10} rope grow />
          <div className="col" style={{ gap: 'var(--space-2)' }}>
            <BathMeta bath={f.bath} distance={f.bath.distance} />
            <h2 className="title-2">{f.bath.name}</h2>
            <p style={{ margin: 0 }}>Bist du gerade hier?</p>
            {app.bookmarks.includes(f.bath.id) && <span className="pill" style={{ alignSelf: 'flex-start' }}><Icon name="bookmark" className="sm" />Auf deiner Merkliste</span>}
          </div>
        </Sheet>
      );
    case 'rate':
      return <RatingSheet bath={f.bath} existing={f.existing} />;
    case 'success':
      return <Success flow={f} />;
  }
}

function LockSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const now = useNow();
  const left = (app.lockedUntil ?? 0) - now;
  useEffect(() => {
    if (left <= 0) app.setFlow({ k: 'locating' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left <= 0]);
  return (
    <Sheet label="Countdown" onClose={onClose}>
      <h2 className="title-2">Kurze Pause</h2>
      <p className="sub" style={{ margin: 0 }}>{REFUSAL_TEXT.cooldown}</p>
      <div className="col" style={{ alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-4) 0' }}>
        <span className="pill tabnum" style={{ fontSize: 17, padding: '8px 16px' }}><Icon name="clock" className="sm" />{fmtCountdown(left)}</span>
        <div style={{ width: '100%' }}><Lane n={10} on={Math.ceil((left / (LOCK_MINUTES * 60_000)) * 10)} /></div>
      </div>
    </Sheet>
  );
}

/** Bewertung, solange noch nicht alle Pflichtangaben drin sind */
type Draft = Omit<Rating, 'req'> & { req: Partial<RequiredRating> };

interface LocalPhoto extends Partial<Photo> {
  blob?: Blob;
  url?: string;
}

/** Bewertung: vier Pflichtangaben füllen die Leine, alles andere ist optional (bis 7 Tage später ergänzbar). */
export function RatingSheet({ bath, existing }: { bath: Bath; existing?: CheckIn }) {
  const app = useApp();
  const [r, setR] = useState<Draft>(() =>
    existing
      ? { req: existing.req, opt: existing.opt, act: existing.act, meters: existing.meters, dur: existing.dur, note: existing.note, feats: existing.feats }
      : { req: {}, opt: {}, act: [], meters: 0, dur: 0, note: '', feats: [] });
  const [photos, setPhotos] = useState<LocalPhoto[]>(() => existing?.photos ?? []);
  const [noPeople, setNoPeople] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const REQ = [['overall', 'Gesamteindruck'], ['clean', 'Sauberkeit'], ['temp', 'Wassertemperatur'], ['crowd', 'Andrang']] as const;
  const missing = REQ.filter(([k]) => !r.req[k]).map(([, l]) => l);
  const toggle = (k: 'act' | 'feats', v: string) => setR((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));

  const addPhoto = async (f: File) => {
    try {
      const blob = await shrinkPhoto(f);
      if (existing) {
        const p = await api.uploadPhoto(existing.id, blob);
        setPhotos((ps) => [...ps, p]);
        app.setCheckins((cs) => cs.map((c) => (c.id === existing.id ? { ...c, photos: [...c.photos, p] } : c)));
      } else setPhotos((ps) => [...ps, { blob, url: URL.createObjectURL(blob) }]);
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };

  const removePhoto = async (i: number) => {
    const p = photos[i];
    if (existing && p.id && p.path) {
      try {
        await api.deletePhoto(p as Photo);
        app.setCheckins((cs) => cs.map((c) => (c.id === existing.id ? { ...c, photos: c.photos.filter((x) => x.id !== p.id) } : c)));
      } catch (e) {
        return app.notify((e as Error).message, 'error');
      }
    }
    setPhotos((ps) => ps.filter((_, j) => j !== i));
  };

  const save = async () => {
    const rating = r as Rating; // Knopf ist erst aktiv, wenn alle Pflichtangaben gesetzt sind
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        const before = app.stats;
        const c = await api.updateCheckIn(existing.id, rating);
        app.setCheckins((cs) => cs.map((x) => (x.id === c.id ? c : x)));
        app.setFlow(null);
        // Strecke, Dauer, Rutsche … können ein Badge freischalten
        const earned = newBadges(before, stats(app.checkins.map((x) => (x.id === c.id ? c : x)), before.acceptedSuggestions));
        if (earned.length) app.celebrate(earned);
        else app.notify('Bewertung gespeichert', 'success');
        return;
      }
      const before = app.stats;
      const newBath = !app.checkins.some((c) => c.bath.id === bath.id);
      const newCountry = !!bath.countryCode && !before.countrySet.has(bath.countryCode);
      const c = await api.checkIn(bath.id, app.location.pos!, app.location.accuracy ?? 9999, rating);
      for (const p of photos) {
        try {
          if (p.blob) c.photos.push(await api.uploadPhoto(c.id, p.blob));
        } catch {
          app.notify('Ein Foto konnte nicht hochgeladen werden. Du kannst es später ergänzen.', 'error');
        }
      }
      app.setCheckins((cs) => [c, ...cs]);
      app.clearDecline(bath.id);
      app.setFlow({ k: 'success', checkin: c, before, newBath, newCountry });
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.code === 'cooldown') return app.setFlow({ k: 'lock' });
      if (e instanceof ApiError && e.code === 'same_bath' && e.until) return app.setFlow({ k: 'same', bath: { ...bath, distance: 0 }, until: e.until });
      setError(e instanceof ApiError && e.code !== 'unknown' ? REFUSAL_TEXT[e.code] : (e as Error).message);
    }
  };

  return (
    <Sheet
      label="Bewertung"
      full
      onClose={() => app.setFlow(null)}
      foot={
        <>
          <button className="btn btn-primary btn-block pr" disabled={missing.length > 0 || busy} onClick={save}>
            {busy ? 'Speichert …' : existing ? 'Änderungen speichern' : 'Bewertung speichern'}
          </button>
          <p className={error ? 'err' : 'foot'} role="status" style={{ margin: 0, textAlign: 'center', justifyContent: 'center' }}>
            {error ?? (missing.length ? `Noch offen: ${missing.join(', ')}` : 'Alles drin. Bahn frei!')}
          </p>
        </>
      }
    >
      <div className="col" style={{ gap: 'var(--space-2)' }}>
        <BathMeta bath={bath} />
        <h2 className="title-2">{bath.name}</h2>
        <p className="sub" style={{ margin: 0 }}>{existing ? 'Du kannst bis 7 Tage nach dem Check-in ergänzen.' : 'Dein Check-in zählt, sobald die vier Pflichtangaben drin sind.'}</p>
      </div>
      <div role="progressbar" aria-label="Pflichtangaben" aria-valuemin={0} aria-valuemax={4} aria-valuenow={4 - missing.length}>
        <Lane n={4} on={4 - missing.length} />
      </div>
      <div className="field">
        <div className="label">Gesamteindruck <span className="tag req">Pflicht</span></div>
        <Stars label="Gesamteindruck" value={r.req.overall} onChange={(v) => setR((x) => ({ ...x, req: { ...x.req, overall: v } }))} />
      </div>
      <div className="field">
        <div className="label">Sauberkeit <span className="tag req">Pflicht</span></div>
        <span className="foot" style={{ marginTop: -6 }}>Becken, Umkleiden, Duschen</span>
        <Stars label="Sauberkeit" value={r.req.clean} onChange={(v) => setR((x) => ({ ...x, req: { ...x.req, clean: v } }))} />
      </div>
      <div className="field">
        <div className="label">Wassertemperatur gefühlt <span className="tag req">Pflicht</span></div>
        <Chips label="Wassertemperatur" options={TEMPS} value={r.req.temp} onChange={(v) => setR((x) => ({ ...x, req: { ...x.req, temp: v } }))} />
      </div>
      <div className="field">
        <div className="label">Andrang <span className="tag req">Pflicht</span></div>
        <Chips label="Andrang" options={CROWDS} value={r.req.crowd} onChange={(v) => setR((x) => ({ ...x, req: { ...x.req, crowd: v } }))} />
      </div>
      <details className="opt" open={!!existing}>
        <summary>Mehr angeben <span className="row"><span className="tag">Optional</span><Icon name="down" className="chev-d sm" /></span></summary>
        <div className="col" style={{ gap: 'var(--space-5)', paddingTop: 'var(--space-3)' }}>
          {OPT_RATINGS.map((o) => (
            <div className="field" key={o}>
              <div className="label">{o}{o.startsWith('Gastro') && <span className="foot">inkl. Pommes</span>}</div>
              <Stars small label={o} value={r.opt[o]} onChange={(v) => setR((x) => ({ ...x, opt: { ...x.opt, [o]: v } }))} />
            </div>
          ))}
          <div className="field">
            <div className="label">Was hast du gemacht?</div>
            <Chips label="Aktivitäten" options={ACTIVITIES} values={r.act} onToggle={(v) => toggle('act', v)} />
          </div>
          <div className="row" style={{ gap: 'var(--space-3)', alignItems: 'flex-start' }}>
            <div className="field" style={{ flex: 1, minWidth: 0 }}>
              <label className="label" htmlFor="r-m">Strecke (m)</label>
              <input className="input tabnum" id="r-m" inputMode="numeric" placeholder="z. B. 2000" value={r.meters || ''} onChange={(e) => setR((x) => ({ ...x, meters: Number(e.target.value.replace(/\D/g, '')) || 0 }))} />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 0 }}>
              <label className="label" htmlFor="r-d">Dauer (Min.)</label>
              <input className="input tabnum" id="r-d" inputMode="numeric" placeholder="z. B. 45" value={r.dur || ''} onChange={(e) => setR((x) => ({ ...x, dur: Number(e.target.value.replace(/\D/g, '')) || 0 }))} />
            </div>
          </div>
          <div className="field">
            <div className="label">Ausstattung bestätigen</div>
            <Chips label="Ausstattung" options={FEATURES} values={r.feats} onToggle={(v) => toggle('feats', v)} />
            <span className="foot">Ab 3 gleichen Angaben fließt das in die Bad-Daten und Filter ein.</span>
          </div>
          <div className="field">
            <label className="label" htmlFor="r-n">Notiz <span className="foot tabnum">{(r.note ?? '').length}/{NOTE_MAX}</span></label>
            <textarea className="input" id="r-n" maxLength={NOTE_MAX} placeholder="Was sollten deine Freunde wissen?" value={r.note} onChange={(e) => setR((x) => ({ ...x, note: e.target.value }))} />
          </div>
          <div className="field">
            <div className="label">Fotos <span className="foot">bis zu {MAX_PHOTOS}, nur für Freunde</span></div>
            {photos.length > 0 && (
              <div className="photos">
                {photos.map((p, i) => (
                  <div className="thumb-x" key={p.id ?? p.url}>
                    {p.url && <img src={p.url} alt={`Foto ${i + 1}`} />}
                    <button type="button" onClick={() => removePhoto(i)} aria-label={`Foto ${i + 1} entfernen`}><Icon name="close" className="sm" /></button>
                  </div>
                ))}
              </div>
            )}
            <label className="check"><input type="checkbox" checked={noPeople} onChange={(e) => setNoPeople(e.target.checked)} /><span>Auf dem Foto sind keine Personen erkennbar.</span></label>
            <p className="foot" style={{ margin: 0 }}>Bitte beachte die Badeordnung. Am besten fotografierst du vom Eingang, von außen oder vor bzw. nach den Öffnungszeiten. Nie in Umkleiden oder Duschen. Ortsdaten werden vor dem Hochladen entfernt.</p>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) addPhoto(f); }} />
            <button type="button" className="btn btn-tinted pr" disabled={!noPeople || photos.length >= MAX_PHOTOS} onClick={() => file.current?.click()}>
              <Icon name="camera" />
              Foto hinzufügen
            </button>
          </div>
        </div>
      </details>
    </Sheet>
  );
}

function Success({ flow }: { flow: Extract<Flow, { k: 'success' }> }) {
  const app = useApp();
  const now = useNow();
  const c = flow.checkin, b = c.bath, s = app.stats;
  const land = countryName(b.countryCode);
  const earned = newBadges(flow.before, s);
  // Glückwunsch-Pop-ups für neue Badges, einmal direkt nach dem Check-in
  useEffect(() => {
    if (earned.length) app.celebrate(earned);
  }, [flow.checkin.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const undoLeft = Date.parse(c.at) + UNDO_MINUTES * 60_000 - now;
  const lines = [
    flow.newBath ? `Neues Bad Nr. ${s.baths}` : `${s.perBath[b.id]}. Besuch hier`,
    flow.newCountry && `Land Nr. ${s.countries}: ${land}`,
    c.firstInBath && 'Du bist die erste Person hier',
    c.pending && 'Ohne Netz gespeichert, wird nachgereicht',
    `${fmtTime(c.at)} Uhr`,
  ].filter(Boolean);
  const done = () => {
    app.setFlow(null);
    app.setTab('collection');
  };
  const undo = async () => {
    try {
      await api.undoCheckIn(c.id);
      app.setCheckins((cs) => cs.filter((x) => x.id !== c.id));
      app.setFlow(null);
      app.notify('Check-in entfernt');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };
  return (
    <div className="success" role="dialog" aria-modal="true" aria-label="Check-in gespeichert">
      <div className="ring" />
      <Lane n={12} rope grow height={8} />
      <div className="col rise" style={{ gap: 'var(--space-2)', animationDelay: '360ms' }}>
        <p className="display">{flow.newCountry ? `Abgetaucht in ${land}!` : 'Bahn frei!'}</p>
        <p className="title-2">{b.name}</p>
        <p className="sub" style={{ margin: 0 }}>{lines.join(' · ')}</p>
      </div>
      {earned.length > 0 && (
        <div className="col rise" style={{ animationDelay: '520ms' }}>
          <span className="cap">Neues Badge</span>
          <div className="row" style={{ gap: 'var(--space-4)', flexWrap: 'wrap' }}>
            {earned.map((x) => <div className="medal" key={x.badge.id} style={{ cursor: 'default' }}><Medal badge={x.badge} level={x.level} spin /></div>)}
          </div>
        </div>
      )}
      <div className="col" style={{ marginTop: 'auto', gap: 'var(--space-2)' }}>
        <button className="btn btn-secondary btn-block pr" autoFocus onClick={done}>Fertig</button>
        {undoLeft > 0 && (
          <button className="btn btn-plain btn-block pr" onClick={undo}>
            <Icon name="undo" />
            Rückgängig · <span className="tabnum">{fmtCountdown(undoLeft)}</span>
          </button>
        )}
        <p className="foot" style={{ textAlign: 'center', margin: 0 }}>Fotos, Strecke und mehr kannst du bis 7 Tage später ergänzen.</p>
      </div>
    </div>
  );
}
