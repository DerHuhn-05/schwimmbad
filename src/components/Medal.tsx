import type { CSSProperties } from 'react';
import type { Badge } from '../lib/badges';
import { Icon } from './Icon';

/**
 * Badge-Medaille: Beckenblau mit Leine, außen ein Ring als Fortschritt zur nächsten Bahn,
 * oben rechts die erreichte Bahn. Letzte Bahn: roter Leinenrand. Gesperrt: grau mit Schloss.
 */
export function Medal({ badge, level, progress = 0, spin = false, small = false }: { badge: Badge; level: number; progress?: number; spin?: boolean; small?: boolean }) {
  const levels = badge.tiers.length;
  const max = level === levels;
  const disc = ['disc', level ? '' : 'locked', max ? 't3' : '', spin ? 'spin' : ''].filter(Boolean).join(' ');
  return (
    <>
      <div className={`medal-ring${max ? ' max' : ''}${small ? ' small' : ''}`} style={{ '--p': max ? 1 : progress } as CSSProperties}>
        <div className={disc}>
          <Icon name={level || !badge.secret ? badge.icon : 'lock'} />
        </div>
        {level > 0 && levels > 1 && <span className="lane-chip tabnum" aria-label={`Bahn ${level} von ${levels}`}>{level}</span>}
      </div>
      {!small && <b>{badge.name}</b>}
    </>
  );
}

/** Kleine Bahnen-Leiste: eine Linie je Bahn, erreichte gefüllt */
export function LanePips({ level, levels }: { level: number; levels: number }) {
  if (levels < 2) return null;
  return (
    <span className="pips" aria-hidden>
      {Array.from({ length: levels }, (_, i) => <i key={i} className={i < level ? 'on' : ''} />)}
    </span>
  );
}
