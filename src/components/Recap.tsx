import { useState } from 'react';
import { Sheet } from './ui';
import { Icon } from './Icon';
import { Medal } from './Medal';
import { laneName } from '../lib/badges';
import { nf, plural } from '../lib/format';
import type { Recap } from '../lib/recap';
import { useApp } from '../state/app';

const km = (m: number) => nf(m / 1000, m && m < 10_000 ? 1 : 0);

/** Kacheln: was in der Woche bzw. im Jahr los war (nur Werte, die es gibt) */
function tiles(r: Recap, count = true): [string, string][] {
  return ([
    [count ? nf(r.count) : '', r.count === 1 ? 'Check-in' : 'Check-ins'],
    [nf(r.baths), r.baths === 1 ? 'Bad' : 'Bäder'],
    [r.newBaths ? nf(r.newBaths) : '', r.newBaths === 1 ? 'neues Bad' : 'neue Bäder'],
    [r.meters ? km(r.meters) : '', 'km geschwommen'],
    [r.minutes >= 60 ? nf(Math.round(r.minutes / 60)) : '', 'Stunden im Wasser'],
    [r.kind === 'year' && r.countries > 1 ? nf(r.countries) : '', 'Länder'],
        [r.streak > 1 ? nf(r.streak) : '', 'Wochen Serie'],
  ] as [string, string][]).filter(([v]) => v);
}

/** Eine Zeile wie „Diese Woche: 3 Bäder, 4,2 km, neues Badge“ */
export function recapLine(r: Recap) {
  return [
    plural(r.baths, 'Bad', 'Bäder'),
    r.meters ? `${km(r.meters)} km` : `${plural(r.count, 'Check-in', 'Check-ins')}`,
    r.badges.length ? (r.badges.length === 1 ? 'neues Badge' : `${r.badges.length} neue Badges`) : '',
  ].filter(Boolean).join(', ');
}

/** Teilbild 1080 × 1350 (Hochformat für Stories und Chats) */
async function image(r: Recap): Promise<Blob> {
  const W = 1080, H = 1350, c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const F = '"Archivo Variable", "Arial Black", sans-serif';
  await Promise.all([800, 600].map((w) => document.fonts?.load(`${w} 40px "Archivo Variable"`))).catch(() => {});
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0a6ebd');
  bg.addColorStop(1, '#2fa4e7');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // Bahnleinen
  for (const y of [410, 1215]) {
    for (let x = 0; x < W; x += 56) {
      g.fillStyle = (x / 56) % 2 ? '#d7202c' : '#ffffff';
      g.beginPath();
      g.ellipse(x + 24, y, 22, 10, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.fillStyle = '#ffffff';
  g.textBaseline = 'alphabetic';
  g.font = `800 44px ${F}`;
  g.fillText('BAHNFREI', 80, 120);
  g.font = `800 ${r.kind === 'year' ? 150 : 124}px ${F}`;
  g.fillText(r.kind === 'year' ? String(r.from.getFullYear()) : 'Bahn frei!', 74, 280);
  g.font = `600 40px ${F}`;
  g.globalAlpha = 0.9;
  g.fillText(r.kind === 'year' ? 'Mein Jahr im Wasser' : r.title.replace(/^Deine Woche · /, 'Meine Woche · '), 80, 350);
  g.globalAlpha = 1;
  // Zahlen im Raster, zwei Spalten
  const list = tiles(r).slice(0, 6);
  list.forEach(([v, l], i) => {
    const x = 80 + (i % 2) * 470, y = 570 + Math.floor(i / 2) * 200;
    g.font = `800 112px ${F}`;
    g.fillText(v, x, y);
    g.font = `600 38px ${F}`;
    g.globalAlpha = 0.9;
    g.fillText(l, x, y + 56);
    g.globalAlpha = 1;
  });
  g.font = `600 40px ${F}`;
  const n = r.badges.length;
  const foot = [r.top && `Lieblingsbad: ${r.top.name}`, n === 1 ? `Neues Badge: ${r.badges[0].badge.name}` : n ? `${n} neue Badges` : ''].filter(Boolean) as string[];
  foot.forEach((t, i) => {
    let s = t;
    while (g.measureText(s).width > W - 160 && s.length > 4) s = s.slice(0, -2);
    g.fillText(s === t ? s : `${s.trimEnd()}…`, 80, 1150 - (foot.length - 1 - i) * 56);
  });
  g.font = `600 34px ${F}`;
  g.globalAlpha = 0.85;
  g.fillText('Bäder sammeln mit Bahnfrei', 80, 1300);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Bild fehlgeschlagen'))), 'image/png'));
}

export function RecapSheet({ r, onClose }: { r: Recap; onClose: () => void }) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      const file = new File([await image(r)], `bahnfrei-${r.key}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: r.title });
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') app.notify('Teilen hat nicht geklappt.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      label={r.title}
      onClose={onClose}
      foot={
        <button className="btn btn-primary btn-block pr" disabled={busy} onClick={share}>
          <Icon name="share" className="sm" /> {busy ? 'Bild wird erstellt …' : r.kind === 'year' ? 'Mein Jahr teilen' : 'Woche teilen'}
        </button>
      }
    >
      <div className="card stat-hero recap-hero">
        <div className="stat-hero-main">
          <span className="cap">{r.title}</span>
          <b className="tabnum">{nf(r.count)}</b>
          <span className="stat-up">{r.count === 1 ? 'Check-in' : 'Check-ins'} · {r.kind === 'year' ? `in ${plural(r.activeWeeks, 'Woche', 'Wochen')}` : recapLine(r)}</span>
        </div>
        <Icon name={r.kind === 'year' ? 'calendar' : 'wave'} className="stat-hero-ic" />
      </div>
      <div className="stat-tiles">
        {tiles(r, false).map(([v, l]) => (
          <div className="card stat-tile" key={l}>
            <b className="tabnum">{v}</b>
            <span className="cap">{l}</span>
          </div>
        ))}
      </div>
      {(r.top || r.bestMonth) && (
        <p className="sub" style={{ margin: 0 }}>
          {r.top && <>Am häufigsten: <b>{r.top.name}</b> ({r.top.n}×)</>}
          {r.top && r.bestMonth && ' · '}
          {r.bestMonth && <>Stärkster Monat: <b>{r.bestMonth}</b></>}
        </p>
      )}
      {r.badges.length > 0 && (
        <div className="col" style={{ gap: 'var(--space-2)' }}>
          <span className="cap">{r.badges.length === 1 ? 'Neues Badge' : 'Neue Badges'}</span>
          <div className="row" style={{ gap: 'var(--space-4)', flexWrap: 'wrap' }}>
            {r.badges.slice(0, 8).map((x) => (
              <div className="medal" key={x.badge.id} style={{ cursor: 'default' }}>
                <Medal badge={x.badge} level={x.level} />
                <span>{laneName(x.badge, x.level)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}
