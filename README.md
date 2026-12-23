# Zahlen-Escape 2 – Flucht aus Marios Pizzeria (eigene Benutzerkonten)

Variante von [wam347/zahlen](https://github.com/wam347/zahlen) **ohne LLDAP**: Jeder legt sich selbst ein Konto an
(Vorname, Nachname, frei gewählter Benutzername, Passwort). Der Klassencode ist optional – ohne Code landet man in der Klasse
„Offen (ohne Klassencode)“, die automatisch angelegt wird.

Escape-Game als Browsergame zu Zahlensystemen (dezimal, binär, hexadezimal) im Szenario „Marios Pizza“.
Baron Bit hat Mario, Luigi und Toad in der Pizzeria eingesperrt – die Teams knacken Raum für Raum die Zahlenschlösser.

| Raum | Ort | Inhalt |
| --- | --- | --- |
| 1 | Vorratskeller | Stellenwerte, Binärsystem mit 4 Bit (Schalter mit Summe, Tabelle) |
| 2 | Küche | 1 Byte = 8 Bit, binär → dezimal, Schalter ohne Summe |
| 3 | Gastraum | Restwertmethode (geführt), dezimal → binär, Binärzahlen vergleichen |
| 4 | Garage | Hexadezimal: A–F, hex ↔ dezimal, 3-stellig |
| 5 | Büro mit Server | binär ↔ hex über Nibbles, Farbcode #RRGGBB, 12 Bit |
| 6 | Baron Bits Tresor | gemischt: zuordnen, IP-Adresse binär, sortieren, dez → hex 4-stellig |

Jeder Raum beginnt mit einer Erklärung in einfacher Sprache (mit Beispieltabellen), dann kommen 3–4 Rätsel und die Tür.
Die Tür öffnet sich erst, wenn alle anderen Rätsel gelöst sind. Jedes Team bekommt eigene Zahlen.

**Spielregeln:** Die Uhr läuft ab Raum 1. Strafzeit: Fehler +20 s, Tipp +30 s, Teil-Lösung +60 s, Lösung zeigen +180 s
(„Lösung zeigen“ erscheint nach dem 2. Tipp oder nach 3 Fehlern). Rangliste nach Räumen und Gesamtzeit.
Nach dem Ausbruch: Endlos-Training mit zufälligen Aufgaben aus allen Räumen.

**Wie bei den anderen Webgames:** Sprachen Deutsch, Englisch, Deutsch + Ukrainisch, Deutsch + Türkisch · Anleitung in einfacher Sprache ·
Lexikon (17 Begriffe) · Team-Chat · Teams mit 1–4 Personen · Lehrerbereich wie Projekt Mario · für iPhone optimiert.

## Starten mit Portainer

1. Stack → Add stack → **Repository**: `https://github.com/wam347/zahlen2`, Branch `main`, Compose-Pfad `docker-compose.yml`
2. Optional `ADMIN_PASSWORD` setzen (Standard: `lehrer`)
3. GitOps-Updates / Webhook aktivieren wie bei den anderen Spielen
4. Spiel auf **Port 8473** (änderbar über die Umgebungsvariable `HOST_PORT`), Lehrerbereich unter `/admin`

Daten liegen im Volume `zahlen2-data` (`/data/db.json`) und bleiben beim Redeploy erhalten.

## Lehrkräfte

- Anmeldung `/admin` (Link unten auf der Startseite) mit `admin` + `ADMIN_PASSWORD` (Standard `lehrer`), weitere Lehrkräfte im Reiter „Lehrkräfte“.
- Klassen anlegen → Klassencode an die Schüler geben. Wer sich ohne Code registriert, steht in der Klasse „Offen“.
- **Freigabe:** bis zu welchem Raum die Klasse kommen darf (Räume immer nacheinander).
- **Übersicht:** Teams × Räume mit Zeit, Fehlern, Tipps, Lösungen; Klick aufs Team zeigt alle Rätsel mit Lösung (rot).
- **Rätsel-Analyse:** Ø Fehler je Rätsel → welche Umrechnung schwerfällt.
- Team zurücksetzen (ab einem Raum oder komplett mit neuen Zahlen), Schüler verwalten, CSV-Export für Excel.

## Lokal testen

```
LLDAP_URL=aus PORT=8473 node server.js
node test.js   # prüft alle Rätsel mit je 2000 Zufallszahlen
```

Keine npm-Abhängigkeiten (Node 18+).

## Aufbau

- `server.js` – API, Konten, Teams, Klassen, Chat, Auswertung
- `rooms.js` – Räume, Rätsel-Generatoren und Prüfung (Lösungen bleiben auf dem Server)
- `public/i18n.js` – alle Texte in vier Sprachen · `public/glossary.js` – Lexikon
- `public/app.js` – Spiel · `public/admin.js` – Lehrerbereich
