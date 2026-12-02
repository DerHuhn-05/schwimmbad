export interface LatLon {
  lat: number;
  lon: number;
}

/** Entfernung zweier Punkte in Metern (Haversine). */
export function distanceM(a: LatLon, b: LatLon): number {
  const R = 6371e3, t = Math.PI / 180;
  const dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Web-Mercator, 0…1 – für die kleine Weltkarte der Sammlung. */
export const mercX = (lon: number) => (lon + 180) / 360;
export function mercY(lat: number) {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}
