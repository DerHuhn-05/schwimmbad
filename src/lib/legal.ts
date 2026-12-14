// Entwürfe – müssen vor dem Start rechtlich geprüft werden. Platzhalter „folgt“ ausfüllen.
export interface LegalDoc {
  title: string;
  sections: { heading?: string; items: string[] }[];
}

export const LEGAL: Record<'impressum' | 'datenschutz' | 'agb', LegalDoc> = {
  impressum: {
    title: 'Impressum',
    sections: [
      { heading: 'Angaben nach § 5 DDG', items: ['Name und ladungsfähige Anschrift des Betreibers – folgt', 'E-Mail-Kontakt – folgt'] },
      { heading: 'Verantwortlich für Inhalte', items: ['folgt'] },
      { heading: 'Nutzerinhalte', items: ['Bewertungen und Fotos stammen von Nutzerinnen und Nutzern. Unangemessene Inhalte kannst du direkt am Inhalt melden.'] },
      { heading: 'Quellen', items: ['Kartendaten © OpenStreetMap-Mitwirkende (ODbL)', 'Kartenkacheln: OpenFreeMap', 'Ländergrenzen: Natural Earth'] },
    ],
  },
  datenschutz: {
    title: 'Datenschutzerklärung',
    sections: [
      { heading: 'Verantwortlich', items: ['Name, Anschrift, E-Mail – folgt'] },
      {
        heading: 'Welche Daten',
        items: [
          'Konto: E-Mail, Benutzername, Passwort-Hash',
          'Check-ins: Bad und Zeitpunkt',
          'Standort: nur zum Abgleich bei geöffneter App, nicht gespeichert, keine Bewegungsspur, nie für andere sichtbar',
          'Bewertungen, Notizen, Fotos (ohne EXIF), Freundesliste',
          'Technische Daten: IP-Adresse in Server-Logs, kurze Frist',
        ],
      },
      {
        heading: 'Zweck und Rechtsgrundlage',
        items: [
          'Nutzung der App (Vertrag, Art. 6 Abs. 1 lit. b DSGVO)',
          'Standortfreigabe und Mitteilungen: Einwilligung, jederzeit widerrufbar',
          'Unter 16 Jahren: Einwilligungen nur mit Zustimmung der Eltern (Art. 8 DSGVO) – Umsetzung folgt',
        ],
      },
      { heading: 'Fotos', items: ['Privat, nur für Freunde. Keine erkennbaren Personen. Löschen entfernt die Datei.'] },
      {
        heading: 'Dienstleister',
        items: [
          'Supabase (Datenbank und Speicher, Region EU/Frankfurt, Auftragsverarbeitungsvertrag)',
          'GitHub Pages (Hosting, Server in den USA – Drittlandübermittlung)',
          'OpenFreeMap (Kartenkacheln)',
          'E-Mail-Versand – folgt',
        ],
      },
      { heading: 'Speicherdauer', items: ['Bis du dein Konto löschst; das entfernt alles. Server-Logs nach kurzer Frist.'] },
      {
        heading: 'Deine Rechte',
        items: ['Auskunft, Berichtigung, Löschung, Datenübertragbarkeit (Export im Profil), Widerspruch', 'Beschwerde bei der Aufsichtsbehörde (Rheinland-Pfalz: LfDI RLP)'],
      },
      { heading: 'Grundsätze', items: ['Keine Werbung, kein Tracking, keine Weitergabe an Dritte.'] },
    ],
  },
  agb: {
    title: 'Nutzungsbedingungen',
    sections: [
      {
        items: [
          'Ein Konto pro Person.',
          'Keine erkennbaren Personen auf Fotos. Badeordnung beachten. Nie in Umkleiden oder Duschen fotografieren.',
          'Ehrlich bewerten, keine Beleidigungen, keine Werbung.',
          'Kein Standort-Spoofing. Bei Missbrauch können Check-ins und Badges entfernt werden.',
          'Gemeldete Inhalte können entfernt und Konten gesperrt werden.',
          'Bewertungen sind Meinungen der Nutzer, keine Angaben des Bades.',
        ],
      },
    ],
  },
};
