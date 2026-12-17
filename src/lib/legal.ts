// Impressum, Datenschutzerklärung und Nutzungsbedingungen.
// Die Angaben zum Betreiber stehen nur hier in OPERATOR. Solange dort etwas fehlt, zeigt die App einen Hinweis.
export interface LegalDoc {
  title: string;
  sections: { heading?: string; items: string[] }[];
}

/** Betreiber der App (Impressum und Datenschutz). Leere Felder erscheinen als „fehlt noch“. */
export const OPERATOR = {
  name: 'Matteo Wricke',
  street: 'Johannesstraße 3',
  city: '85049 Ingolstadt, Deutschland', // PLZ und Ort
  email: 'tresenschicht@gmx.net',
  /** zuständige Datenschutz-Aufsichtsbehörde (nach dem Wohnsitz des Betreibers) */
  authority: 'Bayerisches Landesamt für Datenschutzaufsicht (BayLDA), Promenade 18, 91522 Ansbach',
};

export const UPDATED = 'Dezember 2026';

const v = (x: string) => x || '– fehlt noch –';
const address = () => [OPERATOR.name, OPERATOR.street, OPERATOR.city].map(v).join(', ');
export const legalMissing = () => Object.values(OPERATOR).some((x) => !x.trim());

export function legalDoc(doc: 'impressum' | 'datenschutz' | 'agb'): LegalDoc {
  return LEGAL[doc]();
}

const LEGAL: Record<'impressum' | 'datenschutz' | 'agb', () => LegalDoc> = {
  impressum: () => ({
    title: 'Impressum',
    sections: [
      { heading: 'Angaben gemäß § 5 Digitale-Dienste-Gesetz (DDG)', items: [address(), `E-Mail: ${v(OPERATOR.email)}`] },
      { heading: 'Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV', items: [`${v(OPERATOR.name)}, Anschrift wie oben`] },
      { items: ['Bahnfrei ist ein privates, nicht kommerzielles Projekt.'] },
      {
        heading: 'Inhalte von Nutzerinnen und Nutzern',
        items: [
          'Bewertungen, Notizen, Fotos und Titelbilder stammen von Nutzerinnen und Nutzern und geben deren Meinung wieder, nicht die der Bäder.',
          'Unangemessene Fotos kannst du direkt am Foto melden; sie werden dann sofort ausgeblendet und geprüft. Anderes meldest du per E-Mail.',
        ],
      },
      {
        heading: 'Quellen und Lizenzen',
        items: [
          'Bad- und Kartendaten © OpenStreetMap-Mitwirkende, Open Database License (ODbL)',
          'Kartenkacheln: OpenFreeMap',
          'Ländergrenzen: Natural Earth (gemeinfrei)',
          'Schrift: Archivo, SIL Open Font License',
        ],
      },
    ],
  }),

  datenschutz: () => ({
    title: 'Datenschutzerklärung',
    sections: [
      { heading: 'Verantwortlich', items: [address(), `E-Mail: ${v(OPERATOR.email)}`] },
      {
        heading: 'Kurz gesagt',
        items: [
          'Keine Werbung, kein Tracking, keine Analyse-Werkzeuge, keine Cookies, kein Verkauf von Daten.',
          'Dein Standort wird nur zum Einchecken genutzt und nicht gespeichert.',
          'Deine Check-ins, Bewertungen und Fotos sehen nur du und deine bestätigten Freunde. Ausnahme: Titelbilder von Bädern sehen alle (siehe unten).',
        ],
      },
      {
        heading: 'Aufruf der App',
        items: [
          'Die App liegt bei GitHub Pages (GitHub, Inc., USA). Beim Aufruf verarbeitet GitHub technisch nötige Daten wie IP-Adresse, Zeitpunkt und Browser, um die Seite auszuliefern und vor Angriffen zu schützen (Art. 6 Abs. 1 lit. f DSGVO).',
          'Dabei können Daten in die USA übermittelt werden. GitHub gehört zu Microsoft; Microsoft nimmt am EU-US Data Privacy Framework teil (Angemessenheitsbeschluss, Art. 45 DSGVO).',
        ],
      },
      {
        heading: 'Konto',
        items: [
          'Gespeichert werden E-Mail-Adresse, Benutzername, Passwort (nur verschlüsselt als Hash) und der Zeitpunkt deiner Zustimmung zu den Nutzungsbedingungen.',
          'Deinen Benutzernamen sehen alle angemeldeten Nutzer, damit man dich als Freund finden kann. Heimatstadt, Lieblings-Badtyp und Mitteilungseinstellungen sieht nur du.',
          'E-Mails zur Bestätigung der Adresse und zum Zurücksetzen des Passworts verschickt Supabase (siehe Dienstleister).',
          'Rechtsgrundlage: Vertrag über die Nutzung der App (Art. 6 Abs. 1 lit. b DSGVO).',
        ],
      },
      {
        heading: 'Standort',
        items: [
          'Den Standort fragt die App nur mit deiner Erlaubnis und nur, solange sie geöffnet ist (Einwilligung, Art. 6 Abs. 1 lit. a DSGVO; widerrufbar in den Einstellungen deines Geräts).',
          'Zum Einchecken und für „Bäder in der Nähe“ wird deine Position mit ihrer Genauigkeit an den Server geschickt, um Bäder in der Nähe zu finden und die Entfernung zu prüfen.',
          'Gespeichert werden nur das Bad und der Zeitpunkt des Check-ins – keine Koordinaten und keine Bewegungsspur. Niemand sonst sieht, wo du bist.',
          'Zum Schutz vor Missbrauch prüft die App, ob zwei Check-ins zeitlich und räumlich zusammenpassen; unplausible Check-ins werden markiert.',
        ],
      },
      {
        heading: 'Check-ins, Bewertungen und Freunde',
        items: [
          'Zu jedem Check-in: Bad, Zeitpunkt, deine Bewertung, Aktivitäten, Strecke, Dauer, Notiz und Angaben zur Ausstattung.',
          'Sichtbar für dich und deine bestätigten Freunde. Die Durchschnittsbewertung eines Bades berechnet die App nur aus deinen Bewertungen und denen deiner Freunde.',
          'Geben mindestens drei Personen dieselbe Ausstattung an (z. B. Rutsche), wird sie ohne Namen in die Daten des Bades übernommen.',
          'Freundschaftsanfragen, Freundschaften und Reaktionen auf Check-ins werden gespeichert, bis du sie oder dein Konto löschst.',
          'Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO.',
        ],
      },
      {
        heading: 'Fotos zu Check-ins',
        items: [
          'Nur für dich und deine Freunde sichtbar. Ortsdaten und Kameradaten (EXIF) werden vor dem Hochladen entfernt.',
          'Personen dürfen nicht erkennbar sein. Ein gemeldetes Foto wird sofort ausgeblendet. Zur Prüfung von Meldungen können Admins Fotos einsehen.',
          'Löschst du ein Foto, wird auch die Datei gelöscht.',
        ],
      },
      {
        heading: 'Titelbilder von Bädern',
        items: [
          'Ein Titelbild gehört zum Bad und ist für alle angemeldeten Nutzer sichtbar, zusammen mit dem Benutzernamen der Person, die es hochgeladen hat.',
          'Jeder angemeldete Nutzer kann es ersetzen oder entfernen; die alte Datei wird dann gelöscht. Auch hier werden Ortsdaten entfernt, und Personen dürfen nicht erkennbar sein.',
        ],
      },
      {
        heading: 'Vorschläge und Admins',
        items: [
          'Vorschläge zu Bädern (neues Bad, Änderung, Schließung) werden mit deinem Benutzernamen gespeichert und von Admins geprüft. Angenommene Vorschläge ändern die Bad-Daten für alle.',
          'Admins sind von Bahnfrei ernannte Nutzer. Sie prüfen Vorschläge und Meldungen, bearbeiten Bad-Daten und können dafür Fotos einsehen. Check-ins und Bewertungen anderer sehen sie nicht.',
        ],
      },
      {
        heading: 'Mitteilungen',
        items: [
          'Nur wenn du sie einschaltest (Einwilligung, Art. 6 Abs. 1 lit. a DSGVO). Gespeichert werden die Empfangsadresse deines Geräts und die zugehörigen Schlüssel sowie die Mitteilungen selbst.',
          'Zugestellt werden sie über den Push-Dienst deines Browsers bzw. Geräts (z. B. Apple, Google oder Mozilla). Der Text enthält z. B. Benutzernamen von Freunden und Namen von Bädern.',
          'Ausschalten kannst du sie jederzeit im Profil oder in den Einstellungen deines Geräts; die Empfangsadresse wird dann gelöscht.',
        ],
      },
      {
        heading: 'Karte',
        items: [
          'Die Kartenbilder lädt die App von OpenFreeMap. Dabei erhält deren Server deine IP-Adresse und den gezeigten Kartenausschnitt, um die Kacheln auszuliefern (Art. 6 Abs. 1 lit. f DSGVO).',
        ],
      },
      {
        heading: 'Auf deinem Gerät',
        items: [
          'Die App speichert im Browser-Speicher deines Geräts deine Anmeldung, den letzten Kartenausschnitt, Filter und welche Hinweise du schon gesehen hast. Für den Offline-Start legt sie die App-Dateien in einem Zwischenspeicher ab.',
          'Das ist für die Funktion der App nötig (§ 25 Abs. 2 Nr. 2 TDDDG). Es gibt keine Cookies und nichts davon wird ausgewertet. Beim Abmelden wird die Anmeldung entfernt.',
        ],
      },
      {
        heading: 'Dienstleister',
        items: [
          'Supabase, Inc. (Datenbank, Anmeldung, E-Mail-Versand und Speicher für Fotos) – Server in der EU, mit Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO).',
          'GitHub, Inc. (Bereitstellung der App, siehe „Aufruf der App“).',
          'OpenFreeMap (Kartenbilder, siehe „Karte“).',
          'Push-Dienste der Browser- und Gerätehersteller (nur bei eingeschalteten Mitteilungen).',
        ],
      },
      {
        heading: 'Speicherdauer',
        items: [
          'Deine Daten bleiben gespeichert, bis du sie löschst oder dein Konto löschst. Beim Löschen des Kontos werden alle Check-ins, Bewertungen, Fotos und von dir hochgeladene Titelbilder, Freundschaften und Mitteilungen gelöscht.',
          'Check-ins und Bewertungen kannst du 7 Tage lang ändern; einen Check-in kannst du in den ersten 5 Minuten zurücknehmen.',
          'Server-Protokolle der Dienstleister werden nach deren Fristen gelöscht.',
        ],
      },
      {
        heading: 'Deine Rechte',
        items: [
          'Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit (Export als Datei im Profil) und Widerspruch (Art. 15–21 DSGVO). Schreib dafür einfach eine E-Mail.',
          'Eine Einwilligung kannst du jederzeit mit Wirkung für die Zukunft widerrufen (Art. 7 Abs. 3 DSGVO).',
          `Du kannst dich bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), z. B. bei der für uns zuständigen: ${v(OPERATOR.authority)}.`,
        ],
      },
      {
        heading: 'Kinder und Jugendliche',
        items: [
          'Bist du jünger als 16, schalte Standort und Mitteilungen nur mit Zustimmung deiner Eltern ein (Art. 8 DSGVO).',
        ],
      },
      {
        heading: 'Keine automatisierten Entscheidungen',
        items: ['Badges und Statistiken berechnet die App aus deinen Check-ins. Es gibt keine automatisierten Entscheidungen mit rechtlicher Wirkung und kein Profiling zu Werbezwecken.'],
      },
      { items: [`Stand: ${UPDATED}`] },
    ],
  }),

  agb: () => ({
    title: 'Nutzungsbedingungen',
    sections: [
      {
        heading: 'Grundsätze',
        items: [
          'Bahnfrei ist kostenlos. Ein Konto pro Person.',
          'Ehrlich bewerten, keine Beleidigungen, keine Werbung, nichts Rechtswidriges.',
          'Kein Vortäuschen des Standorts. Bei Missbrauch können Check-ins und Badges entfernt werden.',
        ],
      },
      {
        heading: 'Fotos und Titelbilder',
        items: [
          'Keine erkennbaren Personen. Badeordnung beachten; nie in Umkleiden oder Duschen fotografieren.',
          'Nur eigene Fotos hochladen. Titelbilder sind für alle sichtbar und können von allen ersetzt werden; mit dem Hochladen erlaubst du Bahnfrei, das Bild in der App zu zeigen.',
        ],
      },
      {
        heading: 'Inhalte und Konten',
        items: [
          'Bewertungen sind Meinungen der Nutzer, keine Angaben der Bäder. Öffnungszeiten und Bad-Daten stammen aus OpenStreetMap und können veraltet sein.',
          'Gemeldete oder rechtswidrige Inhalte können entfernt und Konten gesperrt werden.',
          'Du kannst dein Konto jederzeit im Profil löschen.',
        ],
      },
      {
        heading: 'Haftung',
        items: [
          'Die App wird ohne Gewähr bereitgestellt und kann sich ändern oder zeitweise nicht erreichbar sein. Bahnfrei haftet nur für Vorsatz und grobe Fahrlässigkeit sowie bei Verletzung von Leben, Körper oder Gesundheit.',
        ],
      },
      { items: [`Kontakt: ${v(OPERATOR.email)} · Stand: ${UPDATED}`] },
    ],
  }),
};
