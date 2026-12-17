import { describe, expect, it } from 'vitest';
import hardening from '../supabase/hardening.sql?raw';
import schema from '../supabase/schema.sql?raw';
import { ACTIVITIES, CROWDS, FEATURES, OPT_RATINGS, TEMPS } from '../src/api/types';

// Die Datenbank lässt nur bekannte Werte zu (bahnfrei_checkin_ok in hardening.sql und schema.sql).
// Kommt in der App ein Wert dazu, muss er dort auch rein – sonst scheitert jeder Check-in damit.
const files: Record<string, string> = { 'hardening.sql': hardening, 'schema.sql': schema };
const sql = (f: string) => {
  const s = files[f];
  return s.slice(s.indexOf('function public.bahnfrei_checkin_ok'), s.indexOf('alter table public.bahnfrei_checkins add constraint'));
};
const quoted = (s: string) => `'${s.replace(/'/g, "''")}'`;

describe('Erlaubte Werte in der Datenbank = Werte in der App', () => {
  for (const file of ['hardening.sql', 'schema.sql']) {
    const body = sql(file);
    it(`${file}: alle Listen vollständig`, () => {
      for (const v of [...TEMPS, ...CROWDS, ...OPT_RATINGS, ...ACTIVITIES, ...FEATURES]) expect(body).toContain(quoted(v));
    });
  }
});
