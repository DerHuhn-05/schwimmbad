import { useEffect, useState } from 'react';
import { api } from '../api';
import { Icon } from './Icon';
import { isOffline, onNet } from '../lib/offline';
import { streak } from '../lib/recap';
import { load, save } from '../lib/storage';
import { useApp, useNow } from '../state/app';

/** Schmale Leiste über der Tab-Bar: ohne Netz, wartende Check-ins, „Serie in Gefahr“ am Sonntag */
export function StatusBars() {
  const app = useApp();
  const [, tick] = useState(0);
  useEffect(() => onNet(() => tick((x) => x + 1)), []);
  const off = isOffline(), n = api.pending();
  // Netzausfälle merkt sich die App 30 Sekunden: solange ab und zu neu schauen
  useNow(off || n > 0, 5000);
  const today = new Date().toDateString();
  const [hidden, setHidden] = useState(() => load<string>(STREAK_HIDDEN, '') === today);
  const s = streak(app.checkins);

  if (off || n) {
    return (
      <div className="statusbar" role="status">
        <Icon name={off ? 'wave' : 'undo'} className="sm" />
        <span className="grow">
          {off ? 'Offline' : 'Wieder online'}
          {' · '}
          {n ? `${n} Check-in${n > 1 ? 's' : ''} ${off ? (n > 1 ? 'warten auf Netz' : 'wartet auf Netz') : 'werden nachgereicht'}` : 'Karte und Sammlung gehen weiter'}
        </span>
      </div>
    );
  }
  if (s.atRisk && !hidden) {
    return (
      <div className="statusbar risk" role="status">
        <Icon name="calendar" className="sm" />
        <span className="grow"><b>Serie in Gefahr:</b> {s.weeks} {s.weeks === 1 ? 'Woche' : 'Wochen'} – heute noch schwimmen, sonst reißt sie.</span>
        <button className="statusbar-x pr" aria-label="Ausblenden" onClick={() => (save(STREAK_HIDDEN, today), setHidden(true))}>×</button>
      </div>
    );
  }
  return null;
}

const STREAK_HIDDEN = 'bahnfrei-streak-hidden';
