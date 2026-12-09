# Progress

Status of the implementation of the plan in `docs/`. Updated while working.

## Platform (`internal/platform`)

- [x] clock: calendar days as text, Europe/Berlin
- [x] web: common error format, security headers, CSP, embedded UI, built-in API hidden behind proxy
- [x] schema: collections with locked rules, platform collections
- [x] access: roles from Pocket ID groups, prefix roles (`gruppe-*`)
- [x] auth: OIDC with PKCE, state, nonce; sessions with hashed token, idle and max age, CSRF, "Sitzungen beenden", dev sign-in behind build tag
- [x] outbox: jobs in domain transaction, templates, delivery job with backoff, abandoned jobs, mailings with recipients resolved at send time, limit per address
- [x] audit: change log without values
- [x] guard: origin, JSON only, size limit, rate per sender, honeypot, request key hash
- [x] crypt: AES-256-GCM with key id and rotation
- [x] xlsx: export
- [x] retention: data types, periods, approval, preview, job, manual deletions and re-apply after restore
- [x] texts: versioned texts
- [x] app: config from environment, service wiring, jobs, operations routes (ops page, retention, sessions, outbox errors, protocol, mailings, texts)
- [x] commands: `reapply-deletions`, `run-retention` and `end-sessions` for restores
- [x] testutil: real PocketBase in temp dir, fixed clock, captured mails
- [x] tests for roles, CSRF, session end, idle timeout, mailing, outbox retry, confirmation limit, texts, retention

## Services

- [x] S3 care (`fv-betreuung`, `internal/care`)
  - [x] holiday periods, days, capacity, all-or-nothing booking under concurrency, booking number, cancel, move, bulk cancel, waitlist with promote
  - [x] lunch school years, registrations, weekly plans valid from a date, accept/reject, end, day list, meal counts, exports
  - [x] archive: read only, visible to the lead only
  - [x] nightly job, test period command
  - [x] tests: 50 concurrent bookings for the last places, restart, waitlist, plans, lists
- [x] S2 membership (`fv-mitglied`, `internal/membership`)
  - [x] application with SEPA mandate, encrypted IBAN, duplicate hints, review, admit with member number and mandate reference, reject/withdraw clears bank data
  - [x] cancellation from form and paper, assign, confirm with effective date, refuse, revoke
  - [x] nightly exit run: former members keep only name, number and dates
  - [x] member file, relatives, mandate view with audit entry, mandate replace, exports with and without bank data
  - [x] CSV import (dry run first)
  - [x] tests
- [x] S5 documents (`fv-dokumente`, `internal/documents`)
  - [x] folders with paths, group and person shares with inheritance, documents with versions, version conflict, restore, trash, search, ZIP export
  - [x] tests
- [x] boundary test: services do not import each other

## Web (`web/`)

- [x] `web/ui`: API client, router, page base, form elements, table with sort and filter, ops pages (Betrieb, Texte, Rundmail), print styles
- [x] S2 public: Beitritt (person, family, mandate, review, result), Kündigung; intern: overview, applications, members, member file with bank data on request, paper entry, cancellations, former members
- [x] S3 public: Mittag and Ferien forms with three states, waitlist and fully booked handling; intern: today, school years, registrations, day list, meal list, holiday periods, days, occupancy, bookings, day list, staff entry
- [x] S5 intern: areas, folders, upload with checks, versions, shares, search, trash
- [x] Playwright tests on a phone viewport (mocked API): booking conflict, request key on retry, closed period, IBAN check, field errors, upload conflict, file type, sign-in redirect

## Operations

- [x] Makefile (`make check`, `make build`, `make e2e`, `make dev`)
- [x] GitHub Actions CI: checks, Go tests, build, Playwright
- [x] Caddyfile, systemd units with hardening, env examples, restic backup and restore scripts (`deploy/README.md`)
- [x] Pocket ID backup timer and restore script

## Requirements audit (2026-12-09)

Every story in `docs/user-stories.md` and every route in `docs/implementierung/` was checked against the code, per service. Gaps found and closed:

- [x] S2: server checks the mandate and privacy text version; replay with another IBAN is a conflict; mandate reference from a counter; cancellation deletion starts at the effective end; export follows the sort on screen; member file shows its history; print stamp on former members
- [x] S3: server checks the privacy version; per-period notice shown to parents; "Weiteres Kind" keeps contacts; waitlist in order of arrival; archive only after the last day; deletion run also for periods nobody archived
- [x] S2, S3: hidden honeypot field in all public forms
- [x] S5: admin page with all shares; empty folders in the ZIP export; rights filter before list limits; folder hidden for document-only shares
- [x] Ops: manual deletions and revoked shares recorded for restore; restore runs the deletion run; Pocket ID backup and restore; one sender per service in the env examples; recipient count before sending
- [x] Code language: identifiers, comments, CSS classes and slots in English (D20)
- [x] Review of the fixes: restore keeps records still in use, search hides folders of single shares, member lists sort in German order like the screen. Last review found nothing.

## Ausbau (package 7)

- [x] Deadline reminders with the general form link (C9, D25)
- [x] Closing days for school years (D26)
- [x] Image previews in S5 (D27)
- [x] S4 surveys `fv-abfragen` with versioned questions, evaluation and export, wired into build, CI, Playwright and deploy (KOM-03, D28)
- [x] Confirmation of holiday bookings by link (D29)
- [x] Already in earlier rounds: waitlist (FER-03), archive (BET-03), cancellation receipt and change log (MIT-04), receipt mails without child or bank data (C10)
- [x] Review of all topics; confirmed findings fixed (reminder loop, preview memory, survey versions, reopening a survey, confirmation token kept in the outbox, address limit for link mails, expiry racing a confirmation)
- [x] Tests for the lunch deadline, the `test-period` command and mail templates without child or bank data; browser tests for the holiday day page, the period settings and the S4 editor and evaluation

## Not in this repository (by the plan, D30)

- Homepage (WEB-01/02): separate track of the editors. Delivered here: the four entries, the deadline behavior and the `test-period` command, all tested.
- DOK-02 editing at the same time: not built in-house by the plan; the replacement would be Nextcloud. The ZIP export of the folder tree for that move is built.
