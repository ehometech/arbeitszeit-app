# Backup-Konzept

Stand: 24.12.2026. Noch nichts davon ist in Firebase aktiviert.

## 1. Automatisch, täglich (benötigt Blaze-Tarif)
- Geplante Firestore-Backups, 1x täglich, Aufbewahrung 5 Wochen (35 Tage; Maximum 14 Wochen).
- CLI: `firebase firestore:backups:schedules:create --database '(default)' --recurrence DAILY --retention 5w`
- Eine Wiederherstellung legt immer eine neue Datenbank an; die laufende wird nicht überschrieben.
- Die Uhrzeit ist nicht wählbar.

## 2. Manuell
- "Backup" in der App lädt alle Listen, Firmendaten und Entwürfe als JSON.
- Fotodateien liegen bei Cloudinary; der Export enthält nur die Links.
- Die Datei enthält Personendaten und PINs: nicht öffentlich ablegen.
- Empfehlung: jeden Freitag exportieren und im Firmenlaufwerk speichern.

## 3. Kosten (Schätzung bei unter 1 MB Datenbestand)
- Backup-Speicher für 35 Kopien: unter 0,01 € pro Monat.
- Lesen/Schreiben bleibt voraussichtlich im kostenlosen Kontingent.
- Wiederherstellung: ca. 0,20 US-$ je GiB, bei dieser Größe praktisch null.
- Blaze hat keine harte Kostengrenze: Budget-Warnung (z. B. 5 €) einrichten.
- Preise: https://cloud.google.com/firestore/pricing

## 4. Grenze des heutigen Datenmodells
Alle Daten inklusive Papierkorb liegen in einem Dokument (Limit 1 MiB).
Mittelfristig: ein Dokument pro Datensatz (siehe `firebase/target.rules`).
