/** Entfernung zweier Punkte in Metern (Haversine). */
export function dist(a, b) {
  const R = 6371e3, t = Math.PI / 180;
  const dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Lokale Projektion in Metern um einen Bezugspunkt (genau genug für ein Badegelände). */
function toXY(p, ref) {
  const k = 111320;
  return [(p.lng - ref.lng) * k * Math.cos((ref.lat * Math.PI) / 180), (p.lat - ref.lat) * k];
}

function segDist([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inRing([px, py], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Abstand eines Punktes zur Fläche eines Bades in Metern; 0, wenn der Punkt drin liegt.
 * bath.polygon: [[lng,lat], …] (äußerer Ring) – sonst Kreis mit bath.r um den Mittelpunkt.
 */
export function edgeDist(bath, p) {
  if (bath.polygon && bath.polygon.length > 2) {
    const ref = { lat: bath.lat, lng: bath.lng };
    const pt = toXY(p, ref);
    const ring = bath.polygon.map(([lng, lat]) => toXY({ lat, lng }, ref));
    if (inRing(pt, ring)) return 0;
    let m = Infinity;
    for (let i = 0; i < ring.length - 1; i++) m = Math.min(m, segDist(pt, ring[i], ring[i + 1]));
    return m;
  }
  return Math.max(0, dist(p, bath) - (bath.r || 30));
}
