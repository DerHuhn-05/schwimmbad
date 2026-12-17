/** Darunter fasst der Server zusammen (Länder, dann Gruppen); ab hier lädt die Karte die einzelnen Bäder. */
export const SERVER_BELOW_ZOOM = 8;
/** Darunter ein Kreis je Land (ganzes Land sichtbar) */
export const COUNTRY_BELOW_ZOOM = 6.5;
/** Server-Gruppen zwischen Länderansicht und Einzelbädern: etwa eine je so viele Pixel im Quadrat */
export const GROUP_PX = 110;
/**
 * Ab SERVER_BELOW_ZOOM fasst die Karte selbst zusammen – nur Bäder, deren Icons sich auf dem Bildschirm
 * fast berühren (Abstand in Pixeln). Ab CLUSTER_MAX_ZOOM + 1 ist jedes Bad einzeln zu sehen.
 */
export const CLUSTER_PX = 22;
export const CLUSTER_MAX_ZOOM = 11;
