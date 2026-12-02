import { ICONS, type IconName } from '../lib/icons';

export type { IconName };

/** Icon aus dem Bahnfrei-Set. Übernimmt die Textfarbe; `filled` für aktive Tabs (leicht gefüllt). */
export function Icon({ name, size, label, className = '', filled = false }: { name: IconName; size?: number; label?: string; className?: string; filled?: boolean }) {
  return (
    <svg
      className={`i ${className}`}
      width={size ?? 24}
      height={size ?? 24}
      viewBox="0 0 24 24"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      // Größe nur, wenn ausdrücklich gesetzt; sonst gelten die Größen aus app.css (Tabs, Buttons, „sm“)
      style={{ ...(size ? { width: size, height: size } : {}), ...(filled ? { fill: 'currentColor', fillOpacity: 0.16 } : {}) }}
      // feste Pfade aus src/lib/icons.ts, keine Nutzerdaten
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}

/** Das Zeichen: abgerundetes Quadrat in Beckenblau mit drei Leinen, die mittlere rot-weiß. */
export function Mark({ size = 40 }: { size?: number }) {
  const rows = [17.5, 29.5, 41.5];
  const cols = [7.5, 20.5, 33.5, 46.5];
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#0A6EBD" />
      {rows.map((y, r) => cols.map((x, c) => <rect key={`${r}-${c}`} x={x} y={y} width="10" height="5" rx="2.5" fill={r === 1 && c % 2 ? '#D7202C' : '#FFFFFF'} />))}
    </svg>
  );
}
