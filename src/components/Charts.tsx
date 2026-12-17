import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { BATH_TYPES, MAIN_TYPES, type BathType, type CheckIn } from '../api/types';
import { nf } from '../lib/format';
import { Icon } from './Icon';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Zahl, die beim Erscheinen hochzählt */
export function CountUp({ value, digits = 0 }: { value: number; digits?: number }) {
  const [shown, setShown] = useState(() => (reduced() ? value : 0));
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) return setShown(value);
    const start = performance.now(), a = from.current, dur = 700;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur), e = 1 - (1 - k) ** 3;
      setShown(a + (value - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{nf(digits ? shown : Math.round(shown), digits)}</>;
}

type Metric = 'checkins' | 'km' | 'neu';
const METRICS: [Metric, string, string][] = [['checkins', 'Check-ins', ''], ['neu', 'Neue Bäder', ''], ['km', 'Kilometer', 'km']];

/** Letzte 12 Monate als Balken; antippen zeigt den Wert, oben umschaltbar */
export function MonthBars({ checkins }: { checkins: CheckIn[] }) {
  const [metric, setMetric] = useState<Metric>('checkins');
  const months = useMemo(() => {
    const now = new Date();
    const list = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
      return { key: d.getFullYear() * 12 + d.getMonth(), label: d.toLocaleDateString('de-DE', { month: 'narrow' }), long: d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }), checkins: 0, km: 0, neu: 0 };
    });
    const byKey = new Map(list.map((m) => [m.key, m]));
    const seen = new Set<string>();
    for (const c of [...checkins].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
      const d = new Date(c.at), m = byKey.get(d.getFullYear() * 12 + d.getMonth());
      const first = !seen.has(c.bath.id);
      seen.add(c.bath.id);
      if (!m) continue;
      m.checkins++;
      m.km += (c.meters || 0) / 1000;
      if (first) m.neu++;
    }
    return list;
  }, [checkins]);
  const [sel, setSel] = useState(11);
  const max = Math.max(1, ...months.map((m) => m[metric]));
  const cur = months[sel];
  const unit = METRICS.find((x) => x[0] === metric)![2];
  const total = months.reduce((n, m) => n + m[metric], 0);
  return (
    <div className="card chart">
      <div className="seg seg-sm" role="tablist" aria-label="Wert">
        {METRICS.map(([k, l]) => <button key={k} role="tab" aria-selected={metric === k} onClick={() => setMetric(k)}>{l}</button>)}
      </div>
      <div className="chart-head">
        <span className="cap">{cur.long}</span>
        <b className="tabnum"><CountUp value={cur[metric]} digits={metric === 'km' ? 1 : 0} />{unit && <small> {unit}</small>}</b>
        <span className="foot">12 Monate: {nf(total, metric === 'km' ? 1 : 0)}{unit && ` ${unit}`}</span>
      </div>
      <div className="bars" role="list">
        {months.map((m, i) => (
          <button key={m.key} role="listitem" className={`bar-col${i === sel ? ' on' : ''}`} onClick={() => setSel(i)}
            aria-label={`${m.long}: ${nf(m[metric], metric === 'km' ? 1 : 0)} ${METRICS.find((x) => x[0] === metric)![1]}`}>
            <span className="bar-track"><i style={{ '--h': m[metric] / max } as CSSProperties} /></span>
            <span className="bar-lbl">{m.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Verschiedene Bäder je Badtyp als Ring; antippen hebt einen Typ hervor */
export function TypeDonut({ typeBaths }: { typeBaths: Partial<Record<BathType, number>> }) {
  const data = MAIN_TYPES.map((t) => ({ t, n: typeBaths[t] ?? 0 })).filter((x) => x.n > 0);
  const total = data.reduce((a, x) => a + x.n, 0);
  const [sel, setSel] = useState<BathType | null>(null);
  if (!total) return null;
  const R = 52, C = 2 * Math.PI * R, GAP = data.length > 1 ? 3 : 0;
  let off = 0;
  const cur = sel ? data.find((x) => x.t === sel) : null;
  return (
    <div className="card donut-card">
      <svg viewBox="0 0 140 140" className="donut" role="img" aria-label="Bäder nach Badtyp">
        <circle cx="70" cy="70" r={R} className="donut-bg" />
        {data.map((x) => {
          const len = (x.n / total) * C;
          const el = (
            <circle key={x.t} cx="70" cy="70" r={R} className={`donut-seg t-${x.t}${sel && sel !== x.t ? ' dim' : ''}`}
              strokeDasharray={`${Math.max(0.1, len - GAP)} ${C}`} strokeDashoffset={-off} onClick={() => setSel(sel === x.t ? null : x.t)} />
          );
          off += len;
          return el;
        })}
        <text x="70" y="66" className="donut-num">{cur ? cur.n : total}</text>
        <text x="70" y="86" className="donut-lbl">{cur ? BATH_TYPES[cur.t].name : 'Bäder'}</text>
      </svg>
      <div className="legend">
        {MAIN_TYPES.map((t) => {
          const n = typeBaths[t] ?? 0;
          return (
            <button key={t} className={`legend-row${sel === t ? ' on' : ''}${!n ? ' empty' : ''}`} onClick={() => n && setSel(sel === t ? null : t)}>
              <span className={`dot t-${t}`}><Icon name={BATH_TYPES[t].icon} className="sm" /></span>
              <span className="grow">{BATH_TYPES[t].name}</span>
              <b className="tabnum">{n}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const SLOTS: [string, (h: number) => boolean][] = [
  ['Morgens', (h) => h < 10], ['Mittags', (h) => h >= 10 && h < 14], ['Nachmittags', (h) => h >= 14 && h < 18], ['Abends', (h) => h >= 18],
];

/** Wochentag × Tageszeit: wann du schwimmst */
export function WhenHeat({ checkins }: { checkins: CheckIn[] }) {
  const grid = useMemo(() => {
    const g = SLOTS.map(() => DAYS.map(() => 0));
    for (const c of checkins) {
      const d = new Date(c.at), wd = (d.getDay() + 6) % 7, s = SLOTS.findIndex(([, f]) => f(d.getHours()));
      g[s][wd]++;
    }
    return g;
  }, [checkins]);
  const max = Math.max(1, ...grid.flat());
  const [sel, setSel] = useState<[number, number] | null>(null);
  let best: [number, number] = [0, 0];
  grid.forEach((r, s) => r.forEach((v, d) => v > grid[best[0]][best[1]] && (best = [s, d])));
  const show = sel ?? best;
  const v = grid[show[0]][show[1]];
  return (
    <div className="card heat-card">
      <p className="heat-head">
        {sel ? <><b>{v}</b> Check-ins {SLOTS[show[0]][0].toLowerCase()} am {DAYS[show[1]]}</> : <>Am liebsten: <b>{DAYS[best[1]]} {SLOTS[best[0]][0].toLowerCase()}</b></>}
      </p>
      <div className="heat" role="grid" aria-label="Check-ins nach Wochentag und Tageszeit">
        <span />
        {DAYS.map((d) => <span key={d} className="heat-day">{d}</span>)}
        {SLOTS.map(([name], s) => (
          <div key={name} role="row" style={{ display: 'contents' }}>
            <span className="heat-slot">{name}</span>
            {DAYS.map((d, i) => {
              const n = grid[s][i];
              return (
                <button key={d} role="gridcell" className={`heat-cell${sel && sel[0] === s && sel[1] === i ? ' on' : ''}`}
                  style={{ '--v': n / max } as CSSProperties} aria-label={`${d} ${name}: ${n}`}
                  onClick={() => setSel(sel && sel[0] === s && sel[1] === i ? null : [s, i])} />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
