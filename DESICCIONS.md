# Decisions

Decisions made during the implementation. The plan in `docs/` is the base; this file records where the code fills gaps or deviates, and why.

## D1 · English code, German contract

Go and TypeScript identifiers, comments, database collections and fields are English. German stays where it is part of the documented contract with parents, the homepage and the UI: URL paths (`/beitritt`, `/api/v1/ferien/...`), JSON keys of the API (`vorgang`, `tage`, `fehler`), error codes (`ausgebucht`, `konflikt`), Pocket ID group names (`betreuung-leitung`) and all user-facing text.

A mapping of the data model names is in `docs/implementierung/datenmodell.md` → code: see the table in D2.

## D2 · Names of the data model

| Plan (German) | Code |
|---|---|
| personen, sitzungen, postausgang, sendungen, aenderungen, texte, fristen, loeschlaeufe, geloescht | people, sessions, outbox, mailings, audit_log, texts, retention, deletion_runs, deleted |
| erstellt, geaendert | created, updated |
| vorgang, inhalt_hash | request_key, content_hash |
| Status values (offen, gesendet, …) | English values (open, sent, …), mapped to German only in the UI |

Service specific names are listed in the package doc of each service.

## D3 · Package layout

The plan names `internal/kern`, `internal/mitglied`, `internal/betreuung`, `internal/dokumente`. In English: `internal/platform`, `internal/membership`, `internal/care` (with `lunch` and `holiday`), `internal/documents`. Binaries keep the names from the plan (`fv-mitglied`, `fv-betreuung`, `fv-dokumente`) because operations, systemd units and Caddy refer to them.

## D4 · Own rate limiter instead of the PocketBase one

The plan says "Rate-Limiter von PocketBase". Its rules live in the settings and answer with the PocketBase error format. `platform/guard` has a small sliding window limiter (10 submissions per hour and IP) that answers with the common error format `zu_viele_anfragen`. PocketBase rate limits are switched off.

## D5 · Deletion date is computed, not stored

The plan has `loeschen_ab` fields on many tables. The code stores the trigger (decision day, end of school year, last holiday day, …) and computes `trigger + days` in the deletion job. A change of a period by the board then applies to all records at once, and a record created before a period existed is not lost or kept forever by mistake. The operations page shows how many records are due per data type. Each data type must be approved once before the first run (as in the plan).

## D6 · `created` follows the service clock

PocketBase sets `created` with the system clock. A hook sets it from the service clock instead, so the receipt time ("Eingang steht in `erstellt`") and limits work with a fixed reference day in tests. In production both clocks are the same.

## D7 · Pending sign-ins in memory

State, nonce and PKCE verifier of a running sign-in are kept in memory for 10 minutes and bound to the browser by the cookie `__Host-anmeldung`. A restart only cancels sign-ins that are in progress. This avoids another table and a signing key.

## D8 · Dev sign-in only with build tag

`/anmelden/entwicklung` exists only in builds with `-tags dev`. Release builds do not contain the code (plan: "Anmeldung für die Entwicklung nur in Entwicklungsbauten").

## D9 · Confirmation limit per address

The outbox has a flag `confirmation`. At most 5 such mails per address in 24 hours are queued; further ones are skipped and logged, the domain change is still saved (plan: "Die Anmeldung wird trotzdem gespeichert").
