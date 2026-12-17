import { useEffect, useRef, type CSSProperties } from 'react';
import { laneName } from '../lib/badges';
import { nf } from '../lib/format';
import { useApp } from '../state/app';
import { Icon } from './Icon';
import { LanePips, Medal } from './Medal';

const COLORS = ['var(--lane)', 'var(--pool)', 'var(--pool-bright)', '#ffffff', 'var(--t-spass)'];

/** „Herzlichen Glückwunsch“: neu erreichte Badges nacheinander, mit „Weiter“ zum nächsten. */
export function Celebration() {
  const app = useApp();
  const btn = useRef<HTMLButtonElement>(null);
  const cur = app.celebrations[0];
  const total = useRef(0);
  const seen = useRef(0);
  if (!cur) {
    total.current = 0;
    seen.current = 0;
  } else if (app.celebrations.length + seen.current > total.current) {
    total.current = app.celebrations.length + seen.current;
  }
  useEffect(() => {
    if (!cur) return;
    btn.current?.focus({ preventScroll: true });
    try {
      navigator.vibrate?.([30, 40, 60]);
    } catch {
      /* egal */
    }
  }, [cur]);
  if (!cur) return null;

  const { badge, level } = cur;
  const multi = badge.tiers.length > 1;
  const max = level === badge.tiers.length;
  const left = app.celebrations.length - 1;
  const n = total.current - left;
  const next = () => {
    seen.current += 1;
    app.nextCelebration();
  };
  const skip = () => {
    seen.current = 0;
    app.nextCelebration(true);
  };
  const unit = badge.unit ? ` ${badge.unit}` : '';

  return (
    <div className="celebrate" role="dialog" aria-modal="true" aria-label={`Herzlichen Glückwunsch: ${badge.name}`} key={`${badge.id}-${level}`}>
      <div className="celebrate-burst" aria-hidden>
        {Array.from({ length: 28 }, (_, i) => (
          <i key={i} style={{ '--a': `${(i / 28) * 360 + (i % 3) * 7}deg`, '--d': `${90 + (i % 5) * 28}px`, '--c': COLORS[i % COLORS.length], '--s': `${0.7 + (i % 4) * 0.2}` } as CSSProperties} />
        ))}
      </div>
      <div className="celebrate-card">
        <span className="cap celebrate-kicker">{multi ? (max ? 'Alle Bahnen geschafft' : 'Neue Bahn') : 'Neues Badge'}</span>
        <h2 className="display">Herzlichen Glückwunsch!</h2>
        <div className="celebrate-medal">
          <div className="medal" style={{ cursor: 'default' }}><Medal badge={badge} level={level} progress={1} spin /></div>
        </div>
        {multi && <LanePips level={level} levels={badge.tiers.length} />}
        <p className="title-2" style={{ margin: 0 }}>{badge.name}{multi && ` · ${laneName(badge, level)}`}</p>
        <p className="sub" style={{ margin: 0 }}>{badge.text}</p>
        {multi && !max && (
          <p className="foot" style={{ margin: 0 }}>Ziel {nf(badge.tiers[level - 1])} geschafft · {laneName(badge, level + 1)} bei {nf(badge.tiers[level])}{unit}</p>
        )}
        {multi && max && <p className="foot" style={{ margin: 0 }}>Mehr Bahnen gibt es nicht – stark!</p>}
        <div className="col" style={{ gap: 'var(--space-2)', width: '100%', marginTop: 'var(--space-2)' }}>
          <button ref={btn} className="btn btn-primary btn-block pr" onClick={next}>
            {left > 0 ? <>Weiter <span className="celebrate-count tabnum">{n} / {total.current}</span></> : <>Weiter<Icon name="chev" /></>}
          </button>
          {left > 0 && <button className="btn btn-plain btn-block pr" onClick={skip}>Alle überspringen</button>}
        </div>
      </div>
    </div>
  );
}
