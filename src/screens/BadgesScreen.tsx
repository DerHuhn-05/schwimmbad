import { useState } from 'react';
import { Lane, LargeTitle, Sheet } from '../components/ui';
import { Medal } from '../components/Medal';
import { BADGES, TIER_NAMES, badgeState, type Badge } from '../lib/badges';
import { nf } from '../lib/format';
import { useApp } from '../state/app';
import { ProfileButton } from './CollectionScreens';

export function BadgesScreen() {
  const app = useApp();
  const [open, setOpen] = useState<Badge | null>(null);
  const got = BADGES.filter((b) => badgeState(b, app.stats).level > 0).length;
  return (
    <main>
      <div className="wrap">
        <LargeTitle title="Badges" right={<ProfileButton />} />
        <div className="card row" style={{ gap: 'var(--space-4)' }}>
          <div className="stat" style={{ padding: 0 }}>
            <span className="cap">Freigeschaltet</span>
            <b>{got}<span className="sub" style={{ font: '400 17px var(--font-text)' }}> von {BADGES.length}</span></b>
          </div>
          <div style={{ flex: 1 }}><Lane n={BADGES.length} on={got} /></div>
        </div>
        <div className="section">
          <div className="medals">
            {BADGES.map((b) => {
              const st = badgeState(b, app.stats);
              const sub = st.level
                ? b.tiers.length > 1 ? `${TIER_NAMES[st.level - 1]}${st.max ? '' : ` · noch ${nf(st.next! - st.value)}`}` : 'Geschafft'
                : b.secret ? 'Geheim' : `noch ${nf(b.tiers[0] - st.value)}${b.unit ? ` ${b.unit}` : ''}`;
              return (
                <button key={b.id} className="medal pr" onClick={() => setOpen(b)}>
                  <Medal badge={b} level={st.level} />
                  <span>{sub}</span>
                </button>
              );
            })}
          </div>
        </div>
        <p className="foot" style={{ marginTop: 'var(--space-6)' }}>
          Sammel-Badges (Bäder, Städte, Länder) hängen nur an echten GPS-Check-ins. Badges aus Selbstangaben wie Strecke oder Turm sind Spaß-Badges.
        </p>
      </div>
      {open && <BadgeSheet badge={open} onClose={() => setOpen(null)} />}
    </main>
  );
}

function BadgeSheet({ badge, onClose }: { badge: Badge; onClose: () => void }) {
  const app = useApp();
  const st = badgeState(badge, app.stats);
  return (
    <Sheet label={badge.name} onClose={onClose}>
      <div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 'var(--space-3)' }}>
        <div className="medal" style={{ cursor: 'default' }}><Medal badge={badge} level={st.level} spin /></div>
        <p className="sub" style={{ margin: 0 }}>{badge.text}</p>
        {badge.tiers.length > 1 && (
          <div className="row" style={{ gap: 'var(--space-2)', width: '100%' }}>
            {badge.tiers.map((t, i) => (
              <div key={t} className="card flat col" style={{ flex: 1, gap: 2, padding: 'var(--space-3)', background: st.level > i ? 'var(--surface-water)' : 'var(--surface-sunken)' }}>
                <span className="cap">{TIER_NAMES[i]}</span>
                <b className="tabnum">{nf(t)}</b>
              </div>
            ))}
          </div>
        )}
        <p className="headline tabnum" style={{ margin: 0 }}>
          {badge.secret && !st.level ? 'Wird verraten, sobald du es hast.' : `Stand: ${nf(st.value)}${badge.unit ? ` ${badge.unit}` : ''}`}
        </p>
      </div>
    </Sheet>
  );
}
