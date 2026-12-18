import { useState, type CSSProperties } from 'react';
import { LargeTitle, Sheet } from '../components/ui';
import { Icon } from '../components/Icon';
import { LanePips, Medal } from '../components/Medal';
import { BADGES, BADGE_GROUPS, badgeState, laneName, type Badge } from '../lib/badges';
import { nf } from '../lib/format';
import { lastWeek, lastYear, streak } from '../lib/recap';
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
  const run = streak(app.checkins);
  const recaps = [lastYear(), lastWeek()].filter((p) => p !== null);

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
          <div className="streak-row">
            <Icon name="calendar" />
            <span className="grow">
              <span className="cap" style={{ display: 'block' }}>Wochenserie</span>
              <b className="tabnum">{run.weeks}</b> {run.weeks === 1 ? 'Woche' : 'Wochen'} in Folge
            </span>
            <span className="foot" style={{ textAlign: 'right' }}>
              {run.thisWeek ? 'Diese Woche geschafft' : run.atRisk ? 'Heute noch schwimmen!' : run.weeks ? 'Diese Woche noch offen' : 'Schwimm diese Woche, dann geht’s los'}
            </span>
          </div>
          {close.length > 0 && (
            <div className="next-up">
              <span className="cap">Als Nächstes</span>
              {close.map((b) => {
                const st = states.get(b.id)!;
                return (
                  <button key={b.id} className="next-row pr" onClick={() => setOpen(b)}>
                    <span className="next-text">
                      <span className="t">{b.name}</span>
                      <span className="foot">{laneName(b, st.level + 1)} bei {nf(st.next!)}{b.unit ? ` ${b.unit}` : ''}</span>
                    </span>
                    <span className="next-meter">
                      <span className="mini-bar" style={{ '--p': st.progress } as CSSProperties}><i /></span>
                      <span className="foot tabnum">{nf(st.value)} / {nf(st.next!)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {recaps.length > 0 && (
          <div className="list" style={{ marginTop: 'var(--space-4)' }}>
            {recaps.map((p) => (
              <button key={p.key} className="li" onClick={() => app.showRecap(p)}>
                <Icon name={p.kind === 'year' ? 'calendar' : 'wave'} />
                <span className="grow">{p.kind === 'year' ? p.title : 'Wochenrückblick'}</span>
                <Icon name="chev" className="chev" />
              </button>
            ))}
          </div>
        )}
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
        <div className="col" style={{ gap: 'var(--space-2)' }}>
        <div className="pool-head"><span>Bahn</span><span>Ziel{badge.unit ? ` · ${badge.unit}` : ''}</span></div>
        <div className="pool" role="list" aria-label="Bahnen">
          <div className="pool-water-bg">
            {badge.tiers.map((t, i) => {
              const fill = st.level > i ? 1 : st.level === i ? st.progress : 0;
              const state = st.level > i ? 'done' : st.level === i ? 'now' : 'todo';
              return (
                <div key={t} role="listitem" className={`lane-row ${state}`}
                  aria-label={`Bahn ${i + 1}: ${nf(t)}${badge.unit ? ` ${badge.unit}` : ''}${state === 'done' ? ', geschafft' : state === 'now' ? `, ${Math.round(st.progress * 100)} %` : ''}`}>
                  <span className="lane-block tabnum">{i + 1}</span>
                  <span className="lane-track" style={{ '--p': fill } as CSSProperties}>
                    <span className="lane-floor" />
                    <span className="lane-fill" />
                    {state === 'now' && <span className="lane-swimmer"><Icon name="wave" className="sm" /></span>}
                    {state === 'done' && <span className="lane-check"><Icon name="check" className="sm" /></span>}
                  </span>
                  <span className="lane-goal tabnum">{nf(t)}</span>
                </div>
              );
            })}
          </div>
        </div>
        </div>
      )}
    </Sheet>
  );
}
