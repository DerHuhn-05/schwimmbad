import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type CheckIn } from '../api';
import { Icon } from '../components/Icon';
import { Empty, LargeTitle, Lane, MiniStars, Sheet, TypeIcon, place } from '../components/ui';
import { CountUp, MonthBars, TypeDonut, WhenHeat } from '../components/Charts';
import { stats } from '../lib/badges';
import { ago, countryName, fmtDate, fmtTime, nf, plural } from '../lib/format';
import { mercX, mercY } from '../lib/geo';
import { canEdit, canUndo } from '../lib/rules';
import { load, save } from '../lib/storage';
import { useApp, useNow } from '../state/app';

type Mode = 'liste' | 'zeit' | 'welt';
const MODE = 'bahnfrei-collection-mode';
const DAY = 86_400_000;

/** Sammlung: Zahlen, Stammbad, Badtypen, Schwimm-Statistik und die Besuche als Liste, Zeitleiste oder Weltkarte. */
export function CollectionScreen() {
  const app = useApp();
  const s = app.stats;
  const cis = app.checkins;
  const [mode, setModeState] = useState<Mode>(() => load(MODE, 'liste'));
  const [year, setYear] = useState(false);
  const setMode = (m: Mode) => (setModeState(m), save(MODE, m));
  const recent = useMemo(() => cis.filter((c) => Date.parse(c.at) > Date.now() - 30 * DAY), [cis]);
  const recentStats = useMemo(() => stats(recent), [recent]);
  const stamm = s.stamm ? cis.find((c) => c.bath.id === s.stamm!.id)?.bath : null;
  const home = app.user?.homeCity;
  const away = home ? new Set(cis.filter((c) => c.bath.city && c.bath.city !== home).map((c) => c.bath.id)).size : null;

  return (
    <main>
      <div className="wrap">
        <LargeTitle title="Deine Bäder" right={<ProfileButton />} />
        <div className="card stat-hero">
          <div className="stat-hero-main">
            <span className="cap">Bäder gesammelt</span>
            <b className="tabnum"><CountUp value={s.baths} /></b>
            {recentStats.baths > 0 && <span className="stat-up">+{recentStats.baths} in 30 Tagen</span>}
          </div>
          <Icon name="pool" className="stat-hero-ic" />
        </div>
        <div className="stat-tiles">
          {([
            ['city', 'Städte', s.cities],
            ['map', 'Länder', s.countries],
            ['globe', 'Kontinente', s.continents],
            ['checkin', 'Check-ins', s.count],
          ] as const).map(([ic, l, v]) => (
            <div className="card stat-tile" key={l}>
              <span className="stat-ic"><Icon name={ic} className="sm" /></span>
              <b className="tabnum"><CountUp value={v} /></b>
              <span className="cap">{l}</span>
            </div>
          ))}
        </div>
        {away != null && s.baths > 0 && (
          <p className="foot" style={{ margin: 'var(--space-2) 0 0' }}>
            {plural(away, 'Bad', 'Bäder')} außerhalb von {home} · {plural(s.regions, 'Region', 'Regionen')}
          </p>
        )}

        {s.count > 0 && (
          <div className="section">
            <span className="cap">Verlauf</span>
            <MonthBars checkins={cis} />
          </div>
        )}

        {stamm && (
          <div className="section">
            <span className="cap">Stammbad</span>
            <button className="card li pr" onClick={() => app.push({ kind: 'bath', id: stamm.id })}>
              <span className="type-ic"><Icon name="flag" /></span>
              <span className="grow">
                <span className="t" style={{ display: 'block' }}>{stamm.name}</span>
                <span className="sub">{plural(s.stamm!.n, 'Besuch', 'Besuche')}{stamm.city && ` · ${stamm.city}`}</span>
              </span>
              <Icon name="chev" className="chev" />
            </button>
          </div>
        )}

        {s.count > 0 && (
          <div className="section">
            <span className="cap">Nach Badtyp</span>
            <TypeDonut typeBaths={s.typeBaths} />
          </div>
        )}

        {s.count > 2 && (
          <div className="section">
            <span className="cap">Wann du schwimmst</span>
            <WhenHeat checkins={cis} />
          </div>
        )}

        {(s.meters > 0 || s.minutes > 0) && (
          <div className="section">
            <span className="cap">Schwimmen</span>
            <div className="stat-tiles three">
              {([
                ['Gesamt', s.meters / 1000, 1, 'km'],
                ['Längste Einheit', s.longest, 0, 'm'],
                ['Im Wasser', s.minutes / 60, 1, 'Std.'],
              ] as const).map(([l, v, d, u]) => (
                <div className="card stat-tile" key={l}>
                  <b className="tabnum"><CountUp value={v} digits={d} /><small> {u}</small></b>
                  <span className="cap">{l}</span>
                </div>
              ))}
            </div>
            {recentStats.meters > 0 && <p className="foot" style={{ margin: 0 }}>Letzte 30 Tage: {nf(recentStats.meters)} m</p>}
          </div>
        )}

        <div className="section">
          <div className="seg" role="tablist" aria-label="Ansicht">
            {([['liste', 'Liste'], ['zeit', 'Zeitleiste'], ['welt', 'Länder']] as [Mode, string][]).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)}>{l}</button>
            ))}
          </div>
          {!cis.length ? (
            <Empty icon="wave" title="Noch keine Bahn gezogen">
              Geh in ein Bad und tipp unten auf den roten Knopf. Dein erster Check-in bringt das Badge „Erster Sprung“.
            </Empty>
          ) : mode === 'liste' ? (
            <BathList checkins={cis} />
          ) : mode === 'zeit' ? (
            <Timeline checkins={cis} />
          ) : (
            <WorldView codes={[...s.countrySet]} />
          )}
        </div>

        {new Date().getMonth() === 11 && s.count > 0 && (
          <div className="section">
            <button className="card li pr" style={{ background: 'var(--pool)', color: 'var(--on-pool)' }} onClick={() => setYear(true)}>
              <span className="grow">
                <span className="cap" style={{ color: 'var(--on-pool)', opacity: 0.85 }}>Dezember</span>
                <span className="title-2" style={{ display: 'block', color: 'var(--on-pool)' }}>Dein Jahr im Wasser</span>
              </span>
              <Icon name="chev" />
            </button>
          </div>
        )}
      </div>
      {year && <YearSheet onClose={() => setYear(false)} />}
    </main>
  );
}

export function ProfileButton() {
  const app = useApp();
  return (
    <button className="avatar pr" onClick={() => app.push({ kind: 'profile' })} aria-label="Profil und Einstellungen">
      {(app.user?.username ?? '?').slice(0, 1).toUpperCase()}
    </button>
  );
}

function BathList({ checkins }: { checkins: CheckIn[] }) {
  const app = useApp();
  const groups = useMemo(() => {
    const m = new Map<string, CheckIn[]>();
    for (const c of checkins) (m.get(c.bath.id) ?? m.set(c.bath.id, []).get(c.bath.id)!).push(c);
    return [...m.values()];
  }, [checkins]);
  return (
    <div className="list">
      {groups.map((cs) => {
        const b = cs[0].bath;
        const avg = cs.reduce((a, c) => a + c.req.overall, 0) / cs.length;
        return (
          <button key={b.id} className="li" onClick={() => app.push({ kind: 'bath', id: b.id })}>
            <TypeIcon bath={b} />
            <span className="grow">
              <span className="t" style={{ display: 'block' }}>{b.name}</span>
              <span className="sub">{place(b)} · {cs.length}×</span>
            </span>
            <span className="col" style={{ gap: 2, alignItems: 'flex-end' }}>
              <MiniStars value={avg} />
              <span className="foot">{ago(cs[0].at)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Timeline({ checkins }: { checkins: CheckIn[] }) {
  const app = useApp();
  const now = useNow(checkins.some((c) => canUndo(c)), 1000);
  let last = '';
  const undo = async (c: CheckIn) => {
    try {
      await api.undoCheckIn(c.id);
      app.setCheckins((cs) => cs.filter((x) => x.id !== c.id));
      app.notify('Check-in entfernt');
    } catch (e) {
      app.notify((e as Error).message, 'error');
    }
  };
  return (
    <div className="col" style={{ gap: 'var(--space-2)' }}>
      {checkins.map((c) => {
        const month = new Date(c.at).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
        const head = month !== last;
        last = month;
        return (
          <div key={c.id} className="col" style={{ gap: 'var(--space-2)' }}>
            {head && <span className="cap" style={{ marginTop: 'var(--space-3)' }}>{month}</span>}
            <div className="card col" style={{ gap: 'var(--space-2)', padding: 'var(--space-3) var(--space-4)' }}>
              <div className="row" style={{ justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                <button className="headline link" style={{ color: 'var(--ink)', textAlign: 'left' }} onClick={() => app.push({ kind: 'bath', id: c.bath.id })}>{c.bath.name}</button>
                <MiniStars value={c.req.overall} />
              </div>
              <span className="sub">
                {fmtDate(c.at)}, {fmtTime(c.at)} · {c.req.temp} · {c.req.crowd}{c.meters > 0 && ` · ${nf(c.meters)} m`}{c.pending && ' · wartet auf Netz'}
              </span>
              {c.note && <span style={{ fontSize: 15, lineHeight: '20px' }}>{c.note}</span>}
              {c.photos.some((p) => p.url) && (
                <div className="photos">{c.photos.filter((p) => p.url).map((p) => <img key={p.id} src={p.url} alt="Foto vom Bad" loading="lazy" />)}</div>
              )}
              {(canEdit(c, now) || canUndo(c, now)) && (
                <div className="row">
                  {canEdit(c, now) && <button className="btn btn-plain pr" style={{ padding: 0, minHeight: 36 }} onClick={() => app.setFlow({ k: 'rate', bath: c.bath, existing: c })}>Bewertung ergänzen</button>}
                  {canUndo(c, now) && <button className="btn btn-destructive pr" style={{ minHeight: 36 }} onClick={() => undo(c)}><Icon name="undo" className="sm" />Rückgängig</button>}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Natural-Earth-Namen, die von den englischen Ländernamen abweichen
const NE_ALIAS: Record<string, string> = {
  US: 'United States of America', CZ: 'Czechia', BA: 'Bosnia and Herz.', CD: 'Dem. Rep. Congo', DO: 'Dominican Rep.',
  KR: 'South Korea', KP: 'North Korea', CF: 'Central African Rep.', SS: 'S. Sudan', MK: 'Macedonia', CI: "Côte d'Ivoire",
};

let countriesCache: Promise<{ n: string; r: number[][] }[]> | null = null;

/** Kleine Weltkarte: besuchte Länder in Beckenblau (Ländergrenzen: Natural Earth). */
function WorldView({ codes }: { codes: string[] }) {
  const svg = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState<{ d: string; on: boolean }[]>([]);
  useEffect(() => {
    countriesCache ??= fetch('./data/countries.json').then((r) => r.json());
    const en = new Intl.DisplayNames(['en'], { type: 'region' });
    const names = new Set(codes.flatMap((c) => [NE_ALIAS[c], en.of(c)].filter(Boolean) as string[]));
    const W = 360 / 0.86;
    const P = (lon: number, lat: number) => [(mercX(lon) - 0.07) * W, (mercY(lat) - 0.2) * W];
    countriesCache.then((cs) =>
      setPaths(cs.map((c) => ({
        on: names.has(c.n),
        d: c.r.map((r) => {
          let s = '';
          for (let i = 0; i < r.length; i += 2) {
            const [x, y] = P(r[i], r[i + 1]);
            s += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
          }
          return `${s}Z`;
        }).join(''),
      })))).catch(() => {});
  }, [codes.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="card flat" style={{ padding: 0, overflow: 'hidden', background: 'var(--map-sea)' }}>
        <svg ref={svg} viewBox="0 0 360 200" role="img" aria-label={`Weltkarte mit ${codes.length} besuchten Ländern`} style={{ display: 'block', width: '100%' }}>
          {paths.map((p, i) => <path key={i} d={p.d} fill={p.on ? 'var(--pool)' : 'var(--map-land)'} stroke="var(--map-border)" strokeWidth={0.3} />)}
        </svg>
      </div>
      <div className="chips">{codes.map((c) => <span key={c} className="pill">{countryName(c)}</span>)}</div>
    </>
  );
}

function YearSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const y = new Date().getFullYear();
  const cis = app.checkins.filter((c) => new Date(c.at).getFullYear() === y);
  const s = stats(cis);
  const cold = [...cis].filter((c) => c.req.temp === 'zu kalt').sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ?? cis.find((c) => c.req.temp === 'frisch');
  const stamm = s.stamm ? cis.find((c) => c.bath.id === s.stamm!.id)?.bath : null;
  return (
    <Sheet label="Jahresrückblick" onClose={onClose}>
      <Lane n={12} rope />
      <span className="cap">Jahresrückblick {y}</span>
      <p className="display" style={{ fontSize: 34, lineHeight: '38px' }}>
        {plural(s.baths, 'Bad', 'Bäder')}.<br />
        {plural(s.countries, 'Land', 'Länder')}.<br />
        {nf(s.meters / 1000, 1)} km.
      </p>
      <div className="card kv">
        <span>Check-ins</span><b className="tabnum">{s.count}</b>
        <span>Städte</span><b className="tabnum">{s.cities}</b>
        <span>Stammbad</span><b>{stamm?.name ?? '–'}</b>
        {cold && <><span>Härtester Kaltwasser-Tag</span><b>{fmtDate(cold.at)}</b></>}
      </div>
    </Sheet>
  );
}
