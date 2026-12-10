# Betrieb

Dateien für die Installation auf Debian oder Ubuntu. Platzhalter: `verein.example`.

| Dienst | Programm | Port | systemd | Einstellungen | Daten |
|---|---|---|---|---|---|
| S2 Mitgliedschaft | `fv-mitglied` | 8091 | `fv@mitglied` | `/etc/fv/mitglied.env` | `/var/lib/fv-mitglied` |
| S3 Betreuung | `fv-betreuung` | 8092 | `fv@betreuung` | `/etc/fv/betreuung.env` | `/var/lib/fv-betreuung` |
| S5 Dokumente | `fv-dokumente` | 8093 | `fv@dokumente` | `/etc/fv/dokumente.env` | `/var/lib/fv-dokumente` |
| S4 Abfragen | `fv-abfragen` | 8094 | `fv@abfragen` | `/etc/fv/abfragen.env` | `/var/lib/fv-abfragen` |

## Installation je Dienst

```sh
make build                                   # auf dem Build-Rechner oder aus der CI
apt install restic unzip
install -d -m 0755 /opt/fv/bin /etc/fv
install -m 0755 bin/fv-betreuung /opt/fv/bin/
install -m 0755 deploy/backup/fv-backup.sh deploy/backup/fv-restore.sh deploy/backup/fv-pocketid-backup.sh deploy/backup/fv-pocketid-restore.sh /opt/fv/bin/
useradd --system --no-create-home --shell /usr/sbin/nologin fv-betreuung
install -m 0640 -g fv-betreuung deploy/env/betreuung.env.example /etc/fv/betreuung.env   # ausfüllen
cp deploy/systemd/fv@.service deploy/systemd/fv-backup@.* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now fv@betreuung fv-backup@betreuung.timer
```

Caddy: `deploy/Caddyfile` nach `/etc/caddy/Caddyfile`, nicht benötigte Sites entfernen, `systemctl reload caddy`.

Das PocketBase-Dashboard ist nur über einen SSH-Tunnel erreichbar: `ssh -L 8092:127.0.0.1:8092 server`, dann `http://127.0.0.1:8092/_/`. Den ersten Administrator legt `fv-betreuung superuser upsert MAIL PASSWORT --dir /var/lib/fv-betreuung` an.

## Pocket ID

- Ein OIDC-Client je Dienst, Client-ID wie in der Env-Datei (`fv-mitglied`, `fv-betreuung`, `fv-dokumente`, `fv-abfragen`).
- Callback-URL: `https://<dienst>.verein.example/auth/callback`. Logout-URL: `https://<dienst>.verein.example/`.
- Gruppen sind die Rollen: `mitglied-vorstand`, `mitglied-mandat`, `betreuung-leitung`, `betreuung-team`, `dokumente-verwaltung`, `abfragen-pflege` und für Dokumentfreigaben `gruppe-…`.
- Je Dienst eine Gruppe für den Betrieb (D32): `mitglied-betrieb`, `betreuung-betrieb`, `dokumente-betrieb`, `abfragen-betrieb`. Nur diese Gruppe sieht Status, Postausgang, Fristen, Sitzungen und Protokoll. Ohne sie kann niemand Fristen setzen, und ohne Frist lassen sich Schuljahre, Ferienzeiträume und Umfragen nicht öffnen.
- Je Client nur die Gruppen erlauben, die der Dienst kennt. Der Dienst liest die Gruppen bei jeder Anmeldung.
- Ein Entzug wirkt bei der nächsten Anmeldung. Sofort wirkt er über „Sitzungen beenden“ auf der Betriebsseite des Dienstes.
- Pocket ID braucht zwei Verwalter. Bei jedem Vorstandswechsel die Verwalter, die Serverzugänge, den Feldschlüssel und die Sicherungspasswörter prüfen.

## Sicherung

- Jeder Dienst schreibt um 02:00 ein ZIP nach `/var/lib/fv-<dienst>/backups` (14 Stück).
- `fv-backup@<dienst>.timer` kopiert diese Dateien um 03:00 mit restic auf getrennten Speicher. Jeder Dienst hat ein eigenes Repository und ein eigenes Passwort (`deploy/env/restic.env.example`).
- Pocket ID: `fv-pocketid-backup.timer` sichert um 03:30 das ganze Datenverzeichnis (Datenbank, Signaturschlüssel in `keys/`, Uploads). Der Dienst `pocket-id` steht nur für die lokale Kopie nach `/var/backups/pocket-id` still, damit die Datenbank konsistent ist; der Upload läuft danach. Liegt das Verzeichnis nicht unter `/var/lib/pocket-id/data`, `POCKETID_DATA` in `/etc/fv/pocketid.restic.env` setzen.
  ```sh
  install -m 0600 deploy/env/pocketid.restic.env.example /etc/fv/pocketid.restic.env   # ausfüllen
  cp deploy/systemd/fv-pocketid-backup.* /etc/systemd/system/
  systemctl daemon-reload && systemctl enable --now fv-pocketid-backup.timer
  ```
- Der Feldschlüssel `FV_FIELD_KEY` steht nur in `/etc/fv/mitglied.env`, nicht in der Sicherung. Ohne ihn sind die IBAN nicht lesbar.

## Wiederherstellung

```sh
fv-restore.sh betreuung /srv/test/fv-betreuung          # neuester Stand
fv-restore.sh betreuung /srv/test/fv-betreuung 1a2b3c4d # bestimmter Snapshot
```

Das Skript spielt die Sicherung in ein leeres Verzeichnis ein, lässt den Löschlauf laufen, wendet manuelle Löschungen (auch entzogene Freigaben) erneut an und beendet alle Sitzungen. Einträge, die noch gebraucht werden (etwa ein gelöschter Ordner, dessen Dokument mit der Sicherung zurückkam), meldet es als „kept“; diese von Hand prüfen. Danach eine Testinstanz auf dem Verzeichnis starten, Belegung, Rechte und Stichproben prüfen, erst dann umschalten.

Pocket ID:

```sh
fv-pocketid-restore.sh /srv/test/pocket-id   # neuester Stand
systemctl stop pocket-id
mv /var/lib/pocket-id/data /var/lib/pocket-id/data.alt && mv /srv/test/pocket-id /var/lib/pocket-id/data
chown -R pocket-id:pocket-id /var/lib/pocket-id/data && systemctl start pocket-id
```

Danach in Pocket ID prüfen, ob Gruppenentzüge seit der Sicherung fehlen, und sie erneut entziehen. Mit dem alten Signaturschlüssel bleiben die Clients der Dienste gültig.

## Auslieferung

1. Version markieren, CI baut und testet.
2. Sicherung ziehen: im Dashboard (SSH-Tunnel) unter „Backups“ ein Backup anlegen, dann `systemctl start fv-backup@<dienst>`.
3. Programm tauschen, `systemctl restart fv@<dienst>`. Migrationen laufen beim Start.
4. Erreichbarkeit prüfen. Zurück geht es mit dem vorigen Programm und, falls eine Migration lief, mit der Sicherung.
