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

`fv@.service` serves all services (`fv@mitglied`, `fv@betreuung`, `fv@dokumente`, `fv@abfragen`), each with its own user, settings file and state directory. The nightly PocketBase backup runs inside the service at 02:00; `fv-backup@.timer` copies it with restic at 03:00.

## D20 · English code, German contract
Identifiers, comments, CSS classes and slot names are English. Custom element tag names stay German (`fv-feld`, `bt-tageswahl` …), because seiten-und-api.md fixes them. JSON keys, URL paths, error codes and UI text stay German as before. For URL paths, D31 changes this: technical and staff paths are English. Component classes keep the tag prefix (`Fv`, `Mv`, `Bt`, `Dk`) and use English words, for example `BtDayChoice` for `bt-tageswahl`.

## D21 · Holiday day page: date in the URL, id in the API
`/intern/ferien/{zeitraum}/tag/{datum}` takes the date, as seiten-und-api.md names it. The page finds the day of the period with that date and asks the API by day id (`?tag=`), because an id stays valid when a day is moved.

## D22 · Text versions are checked on the server
Public forms must send a published version of the privacy and mandate text; version 0 is only valid while no text exists. Staff entries in S3 come from paper and skip the privacy check. Board mandate entries in S2 must send the current mandate version.

## D23 · Deletion periods start at the documented trigger
Cancellations age from the effective end (confirmed) or the decision (refused, withdrawn). Care data ages from the end of the school year or the last holiday day, whether or not the period was archived. Archiving is only possible after the last day.

## D24 · Ausbau topics are built
Package 7 lists the Ausbau topics one by one. All topics that the plan gives to this repository are built: waitlist and archive (D10), deadline reminders, closing days, previews in S5, S4 surveys and confirmation by link. MIT-04 (receipt and change log) was already part of S2. D19 now covers `fv@abfragen` too. Each topic can stay switched off until the board accepts it: reminders, closing days and confirmation by link are off per period until set.

## D25 · Deadline reminders (C9)
A school year or holiday period can name one care audience and a number of days. The nightly job sends one mailing per deadline through the normal mailing path, so the recipients come from the data at send time. The mail holds only the title, the deadline and the general form link. A moved deadline gets a new reminder. One failing period does not stop the others.

## D26 · Closing days
"Schließtage" means days of a school year without lunch care. They are listed per school year. On such a day the day list is empty and the kitchen order is 0, in view, print and export. Holiday periods list their days one by one and need no closing days.

## D27 · Previews in S5
Only JPEG, PNG and GIF get a preview, made with the Go image packages and scaled to 480 px wide. It has the same right check as the download and is built on each request, never stored. Images above 24 MP get no preview, and only one decode runs at a time, so a crafted file cannot use up the memory. PDF previews would need an external tool, so there are none.

## D28 · S4 surveys (fv-abfragen)
- Own service, own database, own Pocket ID client, role `abfragen-pflege`. It imports no other domain (boundary test).
- No recipient lists and no mail sending: S2 or S3 sends the link `/umfrage/{kennung}` as a mailing to their own audience.
- Fixed question kinds: short text, long text, number, one choice, several choices, yes/no. The form warns against sensitive data.
- Once a survey is open or has answers, a change of the questions raises the version. Every answer keeps its version, and a form loaded before the change is refused.
- Public form protection as in S2 and S3: request key with replay check, honeypot, origin and JSON only, rate limit, privacy text version.
- A survey ends at its deadline or by hand. The deletion period counts from the end. A closed survey only takes a new deadline, so it can open again.

## D29 · Confirmation by link
Switchable per holiday period, with a hold time of 1 to 168 hours (default 48). A form booking keeps its places as normal "booked" places, so they count as occupied everywhere and the booking transaction is unchanged. The booking stores only a SHA-256 hash of a random token. The token travels in the URL fragment of the mail link, so it reaches no server log, and the page confirms only on a button click (a POST), so mail scanners that open links do not confirm. A job every 5 minutes cancels the places of bookings nobody confirmed and mails the parent. Staff entries need no confirmation. The link is outbox data under a `secret_` key, which the outbox deletes once the mail is sent. A given-up mail keeps it until the deletion run, so staff can retry it. The link mail counts toward the daily limit of 5 confirmation mails per address. Because it cannot be skipped like a receipt, a form booking for an address over the limit is refused with 429 and holds no place. The expiry job reloads each booking in its transaction and skips it if it was confirmed in the meantime.

## D30 · Homepage and DOK-02 are not part of this repository
`umsetzungsplanung.md` gives the homepage (WEB-01/02) to the editors as a separate track. This repository delivers only what the plan asks for there: the four stable entries `/beitritt`, `/kuendigung`, `/mittag`, `/ferien`, the deadline behavior (an old link after the deadline creates nothing, cancellation stays possible) and the `test-period` command. All three are tested. DOK-02 (editing together at the same time) is "Im Eigenbau nicht vorgesehen". If the board needs it, a hosted Nextcloud replaces S5, and S5 exports its folder tree as ZIP for the move. That export is built and tested.
Confirmed on 2026-12-09: neither the homepage nor DOK-02 is built in this repository.

## D31 · English paths for technical and staff routes
Since 2026-12-10, at the owner's request, technical and staff paths are English: `/api/v1/internal/...`, the page area `/internal/...` and the sign-in routes `/auth/login`, `/auth/callback`, `/auth/dev`, `/auth/logout`. The public end-user API and the public pages stay German (`/api/v1/ferien`, `/beitritt`, `/umfrage/...` and so on), and so do JSON keys, query parameters and error codes. This changes D20 for URL paths. `docs/implementierung/seiten-und-api.md` still shows the old German paths.

## D32 · Own Pocket ID group for operations
Decided by the owner on 2026-12-10 (UX concept, O2). Each service has one more group: `mitglied-betrieb`, `betreuung-betrieb`, `dokumente-betrieb`, `abfragen-betrieb`. Only this group reaches the operations routes: `/internal/ops`, retention periods and their release, ending sessions, the full change log, the list of failed deliveries and their retry. Texts and mailings are staff work and need the content roles that had the operations page before: `mitglied-vorstand`, `betreuung-leitung` and `abfragen-pflege` (fv-dokumente has neither). `app.Definition` has `ContentRoles` for them, and `OpsRoles` names only the new group. Each new group is part of `Roles`, so sign-in keeps it.
`GET /internal/ops/log` with both `objekt_art` and `objekt_id` stays open to every role of the service, because the member record reads its history from it. This widens it: before, only the lead in fv-betreuung and the admin in fv-dokumente could read it; now the team and every `gruppe-…` person can read the history of an object whose id they know. Without both filters the log needs the ops group.
Consequences: nobody sees "Betrieb" until the owner creates the groups and adds people. Opening a school year, a holiday period or a survey needs a retention period, so the ops group has to set those periods first.

## D33 · Lunch tariffs, homework care and the member question
Decided by the owner on 2026-12-10. This lifts B11 of the UX concept ("no price in the system") for lunch care only. Holiday care still shows only a text note.
- Each school year has a pricing setup: tariffs (name, care days a week, of these long days, monthly price), the time after which a day counts as long, a surcharge for non-members and a monthly price per meal day. Only `betreuung-betrieb` changes it (`PUT /internal/lunch/school-years/{id}/pricing`, page `/internal/ops/tariffs`). No tariffs means the form shows none.
- Parents do not pick a tariff. The form and the server take the cheapest tariff that covers the care days and the long days; on equal price the first in the list. A plan no tariff covers is refused with `wochenplan: kein_tarif`.
- Homework care is a choice per day. It needs a homework weekday (set by the lead in the school year settings) and a long day. It does not change the tariff.
- With tariffs, the form asks "Mitglied im Förderverein?". The answer is stored with the registration and sets the surcharge. Staff plan changes use the stored answer; a registration from before tariffs has none and gets the non-member price.
- Each weekly plan stores its tariff name, tariff amount and meal amount. A later price change does not touch stored plans.
- Amounts are information for parents and staff. Billing stays outside the system. The values of the club website (Mini, Normal, Flex, Vario, Hausi) are not seeded: the ops group enters them per school year.
