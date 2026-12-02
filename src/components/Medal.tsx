import type { Badge } from '../lib/badges';
import { Icon } from './Icon';

/** Badge-Medaille: Beckenblau mit Leine; Gold mit rotem Rand; gesperrt grau mit Schloss. */
export function Medal({ badge, level, spin = false, small = false }: { badge: Badge; level: number; spin?: boolean; small?: boolean }) {
  const cls = ['disc', level ? '' : 'locked', level === 3 ? 't3' : '', spin ? 'spin' : ''].filter(Boolean).join(' ');
  return (
    <>
      <div className={cls} style={small ? { width: 52, height: 52 } : undefined}>
        <Icon name={level ? badge.icon : 'lock'} />
      </div>
      {!small && <b>{badge.name}</b>}
    </>
  );
}
