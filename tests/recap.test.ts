import { describe, expect, it } from 'vitest';
import type { Bath, CheckIn } from '../src/api/types';
import { lastWeek, lastYear, monday, recap, streak } from '../src/lib/recap';

// Lokale Zeit des Testrechners: Daten als lokale Kalendertage bauen
const at = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h).toISOString();
const bath = (id: string, extra: Partial<Bath> = {}): Bath => ({
  id, name: `Bad ${id}`, type: 'hallen', city: 'Köln', region: 'NRW', countryCode: 'DE', continent: 'Europa', lat: 50.93, lon: 6.95,
  features: [], seasonal: false, access: null, status: 'open', ...extra,
});
const ci = (b: Bath, iso: string, meters = 0): CheckIn => ({
  id: `${b.id}-${iso}`, bath: b, at: iso, req: { overall: 4, clean: 4, temp: 'angenehm', crowd: 'leer' }, opt: {}, act: [],
  meters, dur: 0, note: '', feats: [], firstInBath: false, photos: [],
});

describe('Wochenserie', () => {
  // 2027: Mo 4.1., Mo 11.1., Mo 18.1., So 24.1.
  const list = [ci(bath('a'), at(2027, 1, 5)), ci(bath('a'), at(2027, 1, 12)), ci(bath('b'), at(2027, 1, 13))];

  it('zählt Wochen in Folge, auch wenn diese Woche noch offen ist', () => {
    expect(streak(list, new Date(2027, 0, 13, 20))).toEqual({ weeks: 2, thisWeek: true, atRisk: false });
    expect(streak(list, new Date(2027, 0, 20, 12))).toEqual({ weeks: 2, thisWeek: false, atRisk: false });
  });

  it('ist am Sonntag in Gefahr, wenn diese Woche noch nichts war', () => {
    expect(streak(list, new Date(2027, 0, 24, 17)).atRisk).toBe(true);
    expect(streak([...list, ci(bath('a'), at(2027, 1, 23))], new Date(2027, 0, 24, 17)).atRisk).toBe(false);
  });

  it('reißt nach einer ganzen Woche ohne Check-in', () => {
    expect(streak(list, new Date(2027, 0, 26, 9)).weeks).toBe(0);
    expect(streak([], new Date(2027, 0, 24)).atRisk).toBe(false);
  });

  it('Montag der Woche', () => {
    expect(monday(new Date(2027, 0, 10, 23)).getDate()).toBe(4);
    expect(monday(new Date(2027, 0, 11, 0, 30)).getDate()).toBe(11);
  });
});

describe('Rückblicke erst ab 2027', () => {
  it('Wochenrückblick ab der ersten Woche 2027', () => {
    expect(lastWeek(new Date(2026, 11, 28, 10))).toBeNull();
    expect(lastWeek(new Date(2027, 0, 10, 10))).toBeNull();
    const w = lastWeek(new Date(2027, 0, 11, 10))!;
    expect(w.key).toBe('week-2027-01-04');
    expect(w.to.getTime() - w.from.getTime()).toBe(7 * 86_400_000);
  });

  it('Bahnfrei-Jahr vom 28. Dezember bis Ende Januar', () => {
    expect(lastYear(new Date(2026, 11, 30))).toBeNull();
    expect(lastYear(new Date(2027, 0, 15))).toBeNull();
    expect(lastYear(new Date(2027, 11, 27))).toBeNull();
    expect(lastYear(new Date(2027, 11, 28))!.key).toBe('year-2027');
    expect(lastYear(new Date(2028, 0, 31))!.key).toBe('year-2027');
    expect(lastYear(new Date(2028, 1, 1))).toBeNull();
  });

  it('Woche: Bäder, Kilometer, neue Bäder und neue Badges', () => {
    const old = ci(bath('a'), at(2027, 1, 2));
    const week = [ci(bath('a'), at(2027, 1, 5), 1500), ci(bath('b'), at(2027, 1, 7), 2700), ci(bath('c'), at(2027, 1, 9))];
    const r = recap([old, ...week, ci(bath('d'), at(2027, 1, 12))], lastWeek(new Date(2027, 0, 11, 10))!);
    expect(r).toMatchObject({ count: 3, baths: 3, newBaths: 2, meters: 4200, top: null });
    expect(r.badges.map((b) => b.badge.id)).toContain('sammler'); // 3 verschiedene Bäder
    expect(r.badges.map((b) => b.badge.id)).not.toContain('erster'); // gab es schon vorher
  });

  it('Jahr: Lieblingsbad, stärkster Monat, Wochen im Wasser', () => {
    const list = [ci(bath('a'), at(2027, 3, 1)), ci(bath('a'), at(2027, 3, 9)), ci(bath('b'), at(2027, 7, 1)), ci(bath('a'), at(2026, 12, 1))];
    const r = recap(list, lastYear(new Date(2027, 11, 30))!);
    expect(r).toMatchObject({ count: 3, baths: 2, newBaths: 1, activeWeeks: 3, top: { name: 'Bad a', n: 2 }, bestMonth: 'März' });
  });
});
