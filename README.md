# جودة / JOWDA — v4: the platform with real accounts and a database

This is the step after the v3 review build. v3 was a clickable front-end with everything kept in
`localStorage`; v4 is the same product running against a real server: accounts with passwords and
sessions, a database, licence approvals that actually change a company's eligibility, requests that
are delivered to the eligible companies of the section, quotes, and an audit trail.

Nothing here is public. `jowda.net` is still unpaid (Hosny's move), no hosting account exists yet, and
no email leaves the machine — every message is written to an outbox table until a mail provider is
approved. `docs/DEPLOY.md` lists exactly what has to change before it faces a real customer.

## Run it

```
node server/index.js            # http://127.0.0.1:8080   (or: npm start)
```

Node 22+ only, no `npm install`: the server is `node:http` + `node:sqlite`, so there are no
dependencies to audit or break. The database file is created and seeded on first run at
`data/jowda.db` (`DB_PATH` overrides it).

### Test accounts (seeded, local only)

| Account | Login | Role |
| --- | --- | --- |
| إدارة جودة | `admin@jowda.test` | admin — approval queue, sections, companies, requests |
| عميل تجريبي | `customer@jowda.test` | customer — publishes requests, sees quotes |
| 12 companies | `c1@jowda.test` … `c12@jowda.test` | company — licences, inbox, quotes |

Password for all of them: `Demo!2026`. The seed mirrors the Dec 20 demo: 12 companies over the four
sections, three licences left pending so the approval queue has real work, and three requests with
quotes. These accounts exist only in a local database file.

## What is real now

- **Accounts.** Customer and company signup, login, logout, scrypt password hashing, server-side
  sessions in an HttpOnly cookie (only the token's SHA-256 is stored), email verification tokens,
  login rate limiting, and an origin check on every write.
- **Database.** One SQLite file with the whole model: users, sessions, categories, companies,
  licences, requests, request deliveries, quotes, email outbox, audit log. Schema in
  `server/schema.sql`, written to port to Postgres with the notes in `docs/DEPLOY.md`.
- **Sections as data.** The four built-in sections (مصاعد، مكيفات، مطابخ، أبواب) are rows. The admin
  adds a section with its activity types and required licences, and it appears on the home page, the
  map, the new-request form, company signup and the approval queue with no code change. A section can
  be switched off instead of deleted.
- **Approval actually gates work.** A licence sits as `pending` until an admin approves it. The
  company badge, the map, the company profile and request delivery all read the same rule, computed
  on the server: a company receives a request only when every licence its section requires for that
  activity is approved and not expired.
- **Request delivery.** A request is created with a section, an activity, an audience (all eligible
  companies / picked companies / both) and a privacy switch. The server computes the eligible set at
  that moment, refuses ineligible picks with the reason, stores who received it, and only then reports
  the delivery count back to the customer.
- **Map privacy.** `on_map = 0` means the request never appears as a pin for anyone. Public pins carry
  the section, activity and district only: no title, no customer, no details. Details go to the
  delivered companies in their inbox.
- **Quotes.** A delivered company sends one price and note per request; the customer sees every quote
  with the company name on "طلباتي". The customer accepts one: it is marked accepted, the others are
  declined, the request closes, and no company can quote on it afterwards.
- **Audit.** Signups, licence submissions and re-submissions, approvals, rejections, request creation,
  quotes and section changes are all written to an append-only audit table.

## What is still not real

| Area | State | What it needs |
| --- | --- | --- |
| Email | Messages are written to `outbox`, never sent. The verification link is shown in the UI only in dev mode (`JOWDA_DEV=1`, the default). | A mail provider (Resend/Postmark/SES) and a sending domain — needs Hosny's account decision. |
| Government registry | The QR on a document is decoded and shown; the platform does not query any registry. | API access per issuer (commercial register, Baladi, industrial security, civil defence): agreements and credentials, not just code. See the v3 README section reproduced in `docs/DEPLOY.md`. |
| Hosting / domain | Runs on this machine only. | Hosting account + `jowda.net` registration (his move, still unpaid). |
| Payments / subscriptions | Not built. | Deliberately out of scope until he picks a model. |
| Mobile apps | Responsive web only. | Store builds later. |

## Flows, end to end

1. **Company signs up** → picks section + activity → account created, email verification queued →
   company is invisible on the public map until it submits at least one licence.
2. **Company submits a licence** → scans the document (QR decode in the browser) or enters it by hand →
   the row is stored as `pending` with the raw payload, the decoded fields and a thumbnail of the
   document photo.
3. **Admin reviews** → approves or rejects with a note. Approval flips the company to eligible
   immediately; rejection asks for a new document, and a re-submission goes back to `pending`.
4. **Customer publishes a request** → section, activity, district, audience, privacy → the server
   delivers it to the eligible companies and reports how many.
5. **Company sees it in the inbox** with the customer's contact → sends a quote.
6. **Customer sees the quotes** on طلباتي → can close the request.

## Files

```
server/index.js      HTTP server: routes, auth guards, static files
server/db.js         connection, serialisers, and the compliance rules (single source of truth)
server/auth.js       passwords, sessions, email tokens, outbox
server/seed.js       the Dec 20 demo state as database rows
server/schema.sql    the data model (Postgres-friendly)
public/              the pages (the v3 design, now driven by the API)
public/assets/js/api.js         the only place the pages talk to the server
public/assets/js/ui.js          formatting helpers
public/assets/js/pages/*.js     one script per page
public/assets/js/qr-verify.js   QR decode → parse → status (unchanged from v3)
test/e2e.js          69 assertions over the real HTTP API (npm test)
test/screens.js      headless-Chrome screenshot pass + console-error check
shots/               the screenshots from the last pass
docs/DEPLOY.md       what changes for Supabase/Cloudflare, RLS, email, domain
```

## Tests

```
npm test                      # API end-to-end, throwaway database, 69 checks
node test/screens.js          # screenshots into shots/, fails on console errors
```

The API test walks: seed state → signup → verification → request creation → delivery set → map
privacy → company inbox → quote → cross-tenant refusal → admin approve → eligibility flip → reject and
re-submit → new section → registration in the new section → section switch-off → quote acceptance
(accepted / declined / request closed / no late quotes) → role guards → production mode (dev outbox
endpoint absent, no verification link in the response) → session and hash storage checks.

## Decisions worth knowing

- **The rule lives on the server.** v3 computed compliance in the browser; a client could have shown
  any badge it liked. Now `server/db.js` computes it once and both the badge and the delivery rule
  read the same function.
- **A scanned URL is never opened.** The QR payload is stored as text and displayed; the platform does
  not fetch a URL that a document supplied (injection/SSRF path).
- **Hijri dates are not converted silently.** They are flagged for manual confirmation, because a
  wrong conversion would print a false "expired" or "valid" on a licence.
- **Public company pages show licence state, not documents.** Licence number, issuer, expiry and
  status are public; the QR payload, the document photo and the reviewer's note are not.
- **New companies with no licences stay off the public map** instead of showing up as empty shells.
