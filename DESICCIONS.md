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

## D10 · Waitlist and archive are built

FER-03 (waitlist) and BET-03 (archive) are marked "Ausbau". Both are small once the booking and period states exist, so they are in. The waitlist is off per period by default. A waitlist place does not count for occupancy; staff promote it by hand when a place is free. An archived period is read only and visible only to the care lead.

## D11 · IBAN is not part of the content hash

A repeated application with the same request key and other content is a conflict. The hash that detects this leaves the IBAN out: a plain hash over it could be guessed from a small search space. A changed IBAN alone therefore counts as the same request.

## D12 · Cancellation end and mandate reference

- The suggested end of a cancellation is the end of the calendar year of receipt. The board can set another date, but not before the receipt day. The rule is one function (`SuggestEnd`) and easy to change if the statutes say otherwise.
- The mandate reference is `FV-<member number with 6 digits>-<counter>`, e.g. `FV-000042-2`. A new mandate gets the next counter; the old one is ended on the same day.

## D13 · Member import as CSV

The plan asks for an import of the existing list. The code reads CSV with `;` (as Excel writes it in Germany) instead of XLSX. It runs as a dry run by default and writes nothing if any row has an error. The import is one transaction.

## D14 · Role changes take effect at the next sign-in

Groups are read at sign-in and kept in the session. A group removed in Pocket ID takes effect at the next sign-in, or at once with "Sitzungen beenden" on the ops page. This follows the review.

## D15 · Upload limits

S5 accepts files up to 25 MB and only office, text, PDF and image types (no HTML, no SVG). Downloads are always `attachment` with `nosniff`. Caddy allows 26 MB request bodies for the multipart overhead.

## D16 · Lit without decorators

Components use `static properties` with `declare` fields instead of decorators. TypeScript needs no extra options, and the output matches the source. Form fields render into the light DOM, so labels, browser autofill and the global styles work without extra code. Properties never use names of `HTMLElement` (`id`, `title`, `part`, `remove`).

## D17 · Frontend tests with a mocked API

The Playwright tests run the Vite dev server on a phone viewport and answer `/api/v1` from the test. They check the parts the Go tests cannot see: steps, review, request key reuse on retry, fully booked handling, IBAN check, upload conflict. The server rules are covered by the Go tests against a real PocketBase.

## D18 · Restore commands and sender name

- `end-sessions` deletes all staff sessions. `fv-restore.sh` runs it after `reapply-deletions`, as the plan asks for "Sitzungen verwerfen".
- `FV_MAIL_FROM_NAME` defaults to "Förderverein". PocketBase refuses to start with an empty sender name.

## D19 · One systemd template

`fv@.service` serves all three services (`fv@mitglied`, `fv@betreuung`, `fv@dokumente`), each with its own user, settings file and state directory. The nightly PocketBase backup runs inside the service at 02:00; `fv-backup@.timer` copies it with restic at 03:00.

## D20 · English code, German contract
Identifiers, comments, CSS classes and slot names are English. Custom element tag names stay German (`fv-feld`, `bt-tageswahl` …), because seiten-und-api.md fixes them. JSON keys, URL paths, error codes and UI text stay German as before. Component classes keep the tag prefix (`Fv`, `Mv`, `Bt`, `Dk`) and use English words, for example `BtDayChoice` for `bt-tageswahl`.

## D21 · Holiday day page uses the day id
`/intern/ferien/{zeitraum}/tag/{id}` takes the day record id, not the date. The API filters by id (`?tag=`), and an id stays valid when a day is moved. The doc names `{datum}`; the page shows the date in the heading.

## D22 · Text versions are checked on the server
Public forms must send a published version of the privacy and mandate text; version 0 is only valid while no text exists. Staff entries in S3 come from paper and skip the privacy check. Board mandate entries in S2 must send the current mandate version.

## D23 · Deletion periods start at the documented trigger
Cancellations age from the effective end (confirmed) or the decision (refused, withdrawn). Care data ages from the end of the school year or the last holiday day, whether or not the period was archived. Archiving is only possible after the last day.
