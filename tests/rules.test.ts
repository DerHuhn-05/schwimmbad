import { describe, expect, it } from 'vitest';
import type { Bath, CheckIn } from '../src/api/types';
import { BADGES, badgeState, newBadges, stats } from '../src/lib/badges';
import { distanceM } from '../src/lib/geo';
import { canEdit, canUndo, isDeclined, lockedUntil, sameBathUntil } from '../src/lib/rules';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T = Date.UTC(2026, 5, 15, 12);
const iso = (ms: number) => new Date(ms).toISOString();

const bath = (id: string, extra: Partial<Bath> = {}): Bath => ({
  id, name: id, type: 'hallen', city: 'Köln', region: 'NRW', countryCode: 'DE', continent: 'Europa', lat: 50.93, lon: 6.95,
  features: [], seasonal: false, access: null, status: 'open', ...extra,
});
const ci = (b: Bath, at: number, extra: Partial<CheckIn> = {}): CheckIn => ({
  id: `${b.id}-${at}`, bath: b, at: iso(at), req: { overall: 4, clean: 4, temp: 'angenehm', crowd: 'leer' }, opt: {}, act: [],
  meters: 0, dur: 0, note: '', feats: [], firstInBath: false, photos: [], ...extra,
});

describe('Check-in-Regeln', () => {
  it('5-Minuten-Sperre nach dem letzten Check-in', () => {
    expect(lockedUntil([ci(bath('a'), T - 4 * MIN)], T)).toBe(T + MIN);
    expect(lockedUntil([ci(bath('a'), T - 5 * MIN)], T)).toBeNull();
    expect(lockedUntil([], T)).toBeNull();
  });

  it('Dasselbe Bad frühestens nach 12 Stunden', () => {
    const list = [ci(bath('a'), T - 11 * HOUR)];
    expect(sameBathUntil(list, 'a', T)).toBe(T + HOUR);
    expect(sameBathUntil(list, 'b', T)).toBeNull();
    expect(sameBathUntil([ci(bath('a'), T - 12 * HOUR)], 'a', T)).toBeNull();
  });

  it('„Nein“ gilt 30 Minuten oder bis 150 m weg', () => {
    const here = { lat: 50.93, lon: 6.95 };
    const d = { a: { ...here, at: T - 10 * MIN } };
    expect(isDeclined(d, 'a', here, T)).toBe(true);
    expect(isDeclined(d, 'a', here, T + 21 * MIN)).toBe(false);
    expect(isDeclined(d, 'a', { lat: 50.932, lon: 6.95 }, T)).toBe(false); // ~220 m
    expect(isDeclined(d, 'b', here, T)).toBe(false);
  });

  it('Rückgängig 5 Minuten, Ergänzen 7 Tage', () => {
    expect(canUndo({ at: iso(T - 4 * MIN) }, T)).toBe(true);
    expect(canUndo({ at: iso(T - 6 * MIN) }, T)).toBe(false);
    expect(canEdit({ at: iso(T - 6 * DAY) }, T)).toBe(true);
    expect(canEdit({ at: iso(T - 8 * DAY) }, T)).toBe(false);
  });

  it('Entfernung', () => {
    expect(Math.abs(distanceM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }) - 111_195)).toBeLessThan(10);
  });
});

describe('Statistik und Badges', () => {
  it('zählt Bäder, Städte, Länder, Kontinente und das Stammbad', () => {
    const a = bath('a'), b = bath('b', { city: 'Wien', countryCode: 'AT' }), c = bath('c', { city: 'Sydney', countryCode: 'AU', continent: 'Ozeanien', type: 'therme' });
    const s = stats([ci(a, T), ci(a, T - DAY), ci(b, T - 2 * DAY), ci(c, T - 3 * DAY, { meters: 1500 })]);
    expect([s.count, s.baths, s.cities, s.countries, s.continents, s.meters]).toEqual([4, 3, 3, 3, 2, 1500]);
    expect(s.stamm).toEqual({ id: 'a', n: 2 });
    expect(s.types).toEqual({ hallen: 3, therme: 1 });
  });

  it('Stufen und neu freigeschaltete Badges', () => {
    const welt = BADGES.find((b) => b.id === 'welt')!;
    expect(badgeState(welt, { ...stats([]), countries: 10 })).toMatchObject({ value: 10, level: 4, levels: 8, next: 12, max: false, progress: 0.5 });
    expect(newBadges(stats([]), stats([ci(bath('a'), T)])).map((x) => x.badge.id)).toEqual(['erster']);
  });

  it('Frühschwimmer und Eisbader (Freibad im April)', () => {
    const s = stats([ci(bath('f', { type: 'frei' }), new Date(2026, 3, 10, 6, 30).getTime())]);
    expect(s.early).toBe(1);
    expect(s.cold).toBe(1);
  });

  it('Wochenserie, Bädertour, Badtypen', () => {
    const w = (n: number) => new Date(2026, 4, 4 + 7 * n, 10).getTime();
    const s = stats([ci(bath('a'), w(0)), ci(bath('b'), w(1)), ci(bath('c'), w(2)), ci(bath('d', { type: 'frei' }), w(2) + 3600_000), ci(bath('e'), w(5))]);
    expect(s.weekStreak).toBe(3);
    expect(s.bestDay).toBe(2);
    expect(s.typeBaths).toEqual({ hallen: 4, frei: 1 });
  });

  it('Pionier und Kartograf', () => {
    const s = stats([ci(bath('p'), T, { firstInBath: true })], 2);
    expect(badgeState(BADGES.find((b) => b.id === 'pionier')!, s).level).toBe(1);
    expect(badgeState(BADGES.find((b) => b.id === 'kartograf')!, s).level).toBe(1);
  });
});
