import { useState, type CSSProperties } from 'react';
import { LargeTitle, Sheet } from '../components/ui';
import { LanePips, Medal } from '../components/Medal';
import { BADGES, BADGE_GROUPS, badgeState, laneName, type Badge } from '../lib/badges';
import { nf } from '../lib/format';
import { useApp } from '../state/app';
import { ProfileButton } from './CollectionScreens';

export function BadgesScreen() {
  const app = useApp();
  const [open, setOpen] = useState<Badge | null>(null);
  const states = new Map(BADGES.map((b) => [b.id, badgeState(b, app.stats)]));
  const got = BADGES.filter((b) => states.get(b.id)!.level > 0).length;
  const lanes = BADGES.reduce((n, b) => n + states.get(b.id)!.level, 0);
  const allLanes = BADGES.reduce((n, b) => n + b.tiers.length, 0);
  // Nächste erreichbare Bahnen: größter Fortschritt zuerst
  const close = BADGES.filter((b) => !states.get(b.id)!.max && !(b.secret && !states.get(b.id)!.level))
    .sort((a, b) => states.get(b.id)!.progress - states.get(a.id)!.progress).slice(0, 3);

  return (
    <main>
      <div className="wrap">
        <LargeTitle title="Badges" right={<ProfileButton />} />
        <div className="card badge-hero">
          <div className="badge-hero-nums">
            <div>
              <span className="cap">Bahnen geschwommen</span>
              <b className="tabnum">{lanes}<small> / {allLanes}</small></b>
            </div>
            <div>
              <span className="cap">Badges</span>
              <b className="tabnum">{got}<small> / {BADGES.length}</small></b>
            </div>
          </div>
          <div className="hero-bar" style={{ '--p': lanes / allLanes } as CSSProperties}><i /></div>
          {close.length > 0 && (
            <div className="next-up">
              <span className="cap">Als Nächstes</span>
              {close.map((b) => {
                const st = states.get(b.id)!;
                return (
                  <button key={b.id} className="next-row pr" onClick={() => setOpen(b)}>
                    <span className="grow">
                      <span className="t">{b.name}</span>
                      <span className="foot"> · {laneName(b, st.level + 1)} bei {nf(st.next!)}{b.unit ? ` ${b.unit}` : ''}</span>
                    </span>
                    <span className="mini-bar" style={{ '--p': st.progress } as CSSProperties}><i /></span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {BADGE_GROUPS.map((g) => {
          const list = BADGES.filter((b) => b.group === g);
          return (
            <div className="section" key={g}>
              <span className="cap">{g}</span>
              <div className="medals">
                {list.map((b) => {
                  const st = states.get(b.id)!;
                  const sub = st.level
                    ? st.max ? (b.tiers.length > 1 ? 'Alle Bahnen' : 'Geschafft') : `noch ${nf(st.next! - st.value)}`
                    : b.secret ? 'Geheim' : `noch ${nf(b.tiers[0] - st.value)}`;
                  return (
                    <button key={b.id} className="medal pr" onClick={() => setOpen(b)}>
                      <Medal badge={b} level={st.level} progress={st.progress} />
                      <LanePips level={st.level} levels={b.tiers.length} />
                      <span>{sub}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="foot" style={{ marginTop: 'var(--space-6)' }}>
          Jedes Badge hat bis zu 8 Bahnen. Sammel-Badges (Bäder, Städte, Länder) hängen nur an echten GPS-Check-ins; Strecke, Dauer, Turm und Rutsche sind Selbstangaben.
        </p>
      </div>
      {open && <BadgeSheet badge={open} onClose={() => setOpen(null)} />}
    </main>
  );
}

function BadgeSheet({ badge, onClose }: { badge: Badge; onClose: () => void }) {
  const app = useApp();
  const st = badgeState(badge, app.stats);
  const hidden = badge.secret && !st.level;
  return (
    <Sheet label={badge.name} onClose={onClose}>
      <div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 'var(--space-3)' }}>
        <div className="medal" style={{ cursor: 'default' }}><Medal badge={badge} level={st.level} progress={st.progress} spin /></div>
        <p className="sub" style={{ margin: 0 }}>{hidden ? 'Geheimes Badge – wird verraten, sobald du es hast.' : badge.text}</p>
        {!hidden && (
          <p className="headline tabnum" style={{ margin: 0 }}>
            Stand: {nf(st.value)}{badge.unit ? ` ${badge.unit}` : ''}
            {!st.max && <span className="sub"> · {laneName(badge, st.level + 1)} bei {nf(st.next!)}</span>}
          </p>
        )}
      </div>
      {!hidden && badge.tiers.length > 1 && (
        <div className="pool-lanes" role="list" aria-label="Bahnen">
          {badge.tiers.map((t, i) => {
            const fill = st.level > i ? 1 : st.level === i ? st.progress : 0;
            return (
              <div key={t} role="listitem" className={`pool-lane${st.level > i ? ' done' : ''}${st.level === i ? ' now' : ''}`}>
                <span className="pool-no tabnum">{i + 1}</span>
                <span className="pool-water"><i style={{ '--p': fill } as CSSProperties} /></span>
                <span className="pool-goal tabnum">{nf(t)}</span>
              </div>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}
