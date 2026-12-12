# Datenverlust – Notfall- und Migrationsplan (12.12.2026)

Status: Entwurf, keine Produktionsfreigabe. Die Änderung in index.html ist eine konservative Schutzschicht, keine fertige Datenmigration. Sie verhindert ungeprüfte automatische Schreibvorgänge neuer Clients. Alte Clients können weiterhin schreiben, solange Serverregeln dies zulassen.

## 1. Sofortmaßnahmen / Wiederherstellung
- Alle Benutzer informieren: App nicht mehr öffnen/speichern, keine Cache-/App-Daten löschen. Mögliche Offline-Geräte offline halten. Browserprofil oder vorhandene JSON-Backups sicher kopieren; niemals im öffentlichen Repository speichern. Backups enthalten personenbezogene Daten und ggf. PINs.
- Autorisierter Firebase-Administrator: nach Sicherung der vorhandenen Regeln und Prüfung der Auswirkungen vorübergehend Client-Schreibzugriff auf Firestore sperren; auch alte Clients und offene Tabs berücksichtigen. Keine Daten löschen.
- Im Google-Cloud-Projekt arbeitszeit-app-101d8 die Datenbank (default) prüfen: Disaster Recovery, vorhandene Backups, earliestVersionTime, PITR, tatsächlicher savedAt-Wert des Dokuments arbeitszeit/firma1. savedAt ist ein Client-Zeitstempel und kein sicherer Audit-Zeitpunkt. Cloud Audit Logs auswerten, falls Data Access Logging vorher aktiviert war.
- Falls PITR/Backup verfügbar: in separate Datenbank klonen/wiederherstellen, nicht bestehende Datenbank löschen. Versionszeitpunkt vor dem ersten beobachteten Verlust wählen. PITR ohne vorherige Aktivierung ermöglicht normalerweise nur die letzte Stunde; späteres Aktivieren stellt keine älteren Daten wieder her.
- Wiederhergestellte und aktuelle Daten sowie Offline-Exporte separat sichern und vergleichen: Mitarbeiter, Projekte, Arbeitszeit-Einträge, Berichte, Protokolle, Fotos und Dokumentverweise; keine Datensätze erfinden. Prüfen, ob Indizes ma, mitarbeiterIds, zeiten und timers auf die richtigen Mitarbeiter zeigen. Fotos und Dokumente in den externen Speichern ebenfalls prüfen.
- Vor der Übernahme: Verantwortlicher bestätigt Datenbestand, Zuordnung und Differenzen. Export des aktuellen Produktionsstands sichern. Keine unkontrollierte Zusammenführung oder Wiederherstellung über die alte App.

## 2. Schutzschicht in diesem Branch
- Nur bestätigte Server-Snapshots als Ausgangspunkt; niemals bei App-Start automatisch schreiben.
- Firestore-Transaktion vergleicht den erwarteten vollständigen Geschäftsstand; konkurrierende Änderungen oder fehlendes Dokument stoppen die Synchronisierung.
- Vollständige Leerung bisher gefüllter Listen stoppt den Sync; legitime Löschung der letzten Position braucht eine spätere explizite Admin-Lösung.
- Bei Start mit abweichender lokaler Kopie oder lokalen Offline-Änderungen: konservative Konfliktsperre statt automatischer Zusammenführung. Offline-Daten müssen manuell gesichert/abgeglichen werden. Eine Konfliktauflösung und ein dauerhaftes Revisionsprotokoll fehlen.
- Erster vorheriger lokaler Stand bleibt als zusätzliche lokale Kopie erhalten, soweit Browserspeicher verfügbar. Export im Arbeitgeberbereich. Kein Ersatz für externes Backup und keine garantierte Rettung alter bereits überschriebener Daten.
- Entwürfe dürfen durch update kein fehlendes Hauptdokument neu erstellen. Diese Änderung schützt keine alten Clients.
- CI: node --test tests/firestore-sync.test.cjs (Mocks; keine echten Cloud-Aufrufe).

## 3. Zielarchitektur (noch umzusetzen)
- Zunächst isolierte Testdatenbank/Emulator mit synthetischen Testdaten. Kein Schreibzugriff auf Produktion.
- Stabile IDs für Mitarbeiter, Projekte, Zeitbuchungen und Berichte. Separate Dokumente unter companies/{companyId}/employees, projects, timeEntries, reports, protocols, attachments und auditEvents. Zeitbuchungen und Berichte referenzieren IDs, keine Array-Indizes. Einmalige, versionierte, idempotente Migration mit Mapping-Tabelle und Prüfbericht; keine Löschung der Legacy-Kopie.
- Firebase Authentication und Firmenzugehörigkeit/Rollen serverseitig durchsetzen. Der lokale PIN ist keine serverseitige Autorisierung. Regeln standardmäßig verweigern, nur zulässige Felder/Operationen pro Rolle gestatten. Unautorisierte Client-Löschungen und Legacy-Schreibpfad sperren. Storage-Regeln, externe Uploads und öffentliche Kalenderfreigaben getrennt prüfen; keine Geheimnisse oder Personaldaten ins öffentliche GitHub-Repo aufnehmen. Regeln erst nach Test und Freigabe ausrollen.
- Revisionsnummer pro Dokument, Transaktionen oder serverseitig validierte Operationen; Offline-Warteschlange mit explizitem Konfliktstatus, idempotenten IDs und bestätigtem Upload. Keine automatische Komplettüberschreibung.
- Löschungen als Soft Delete mit Wiederherstellung und Auditprotokoll, rollenbasierte Bestätigung. Korrekturen von Arbeitszeiten nachvollziehbar.
- Tägliche geplante Firestore-Backups (z. B. 30 Tage nach Prüfung von Kosten/Datenschutz), PITR aktivieren sofern verfügbar; separate Backupstrategie für Storage und externe Fotodienste. Wiederherstellung in Testdatenbank regelmäßig prüfen. Backup- und PITR-Konfiguration erfordert autorisierten Admin und ggf. kostenpflichtigen Tarif.
- Abnahme: gleichzeitige Änderungen zweier Geräte, Offline/Online, Konflikt, alte Version, leerer Cache, Schreibfehler, abgelaufene Auth, Rechte jedes Rollenprofils, Zuordnung von Arbeitszeiten, Restore mit Zähl- und Referenzabgleich. Produktionswechsel erst nach schriftlicher Freigabe und Backup.

Offizielle Dokumentation:
- https://firebase.google.com/docs/firestore/use-pitr
- https://firebase.google.com/docs/firestore/backups
- https://firebase.google.com/docs/firestore/security/get-started
