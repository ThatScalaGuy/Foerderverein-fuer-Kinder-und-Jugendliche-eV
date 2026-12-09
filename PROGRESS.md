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
- [x] testutil: real PocketBase in temp dir, fixed clock, captured mails
- [x] tests for roles, CSRF, session end, idle timeout, mailing, outbox retry, confirmation limit, texts, retention

## Services

- [ ] S3 care (`fv-betreuung`): holiday booking, lunch
- [ ] S2 membership (`fv-mitglied`)
- [ ] S5 documents (`fv-dokumente`)

## Web

- [ ] `web/ui` shared Lit components, router, API client
- [ ] public and internal bundles per service

## Operations

- [ ] Makefile, CI
- [ ] Caddyfile, systemd units, backup and restore scripts, Pocket ID setup notes
