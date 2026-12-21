# From this machine to a real deployment

Nothing in this document has been executed. It is the exact list of what changes when Hosny approves
the accounts and the domain. Everything below is free-tier compatible except the domain itself.

## 0. The fastest free trial (no Supabase needed)

For a "try it yourself" URL before any real data: put the repo on GitHub, create a free Render (or
Fly) web service from it, start command `node server/index.js`, environment `JOWDA_DEV=0` once email
is wired. No card, no database service. Caveats to state plainly: the free instance sleeps when idle
and its disk is wiped on redeploy, so the seeded demo data resets — acceptable for a trial, not for
real companies. Supabase comes in when accounts and data have to persist.

Cloudflare Pages alone cannot host this build: the API needs a Node runtime and a database. A
Cloudflare deployment means a Workers + D1 port (different runtime, different database API), which is
a project of its own, not a deploy step.

## 1. Where it runs

| Piece | Target | Cost |
| --- | --- | --- |
| Static pages (`public/`) | Cloudflare Pages (or any static host) | free |
| API + database | Supabase (Postgres + Auth + Storage) with the API as either Supabase Edge Functions or a small Node service on Fly/Render | free tier |
| Email | Resend / Postmark / SES free tier | free up to a few thousand/month |
| Domain | `jowda.net` at Cloudflare, already in his cart, unpaid | ~$11.86 first year |

Two account approvals are still open (Supabase, GitHub on his email). Do not create them without his
go-ahead.

## 2. Schema port: SQLite → Postgres

`server/schema.sql` was written to stay close to Postgres. The differences to apply:

| SQLite here | Postgres |
| --- | --- |
| `TEXT` ids (uuid strings) | `uuid` (or keep `text` — no need to change) |
| `TEXT` ISO timestamps | `timestamptz` |
| `INTEGER` 0/1 booleans | `boolean` |
| `TEXT` json columns (`types`, `requirements`, `flags`) | `jsonb` |
| `INTEGER PRIMARY KEY AUTOINCREMENT` (audit) | `bigserial` |
| `UNIQUE (company_id, kind)` | same |

Everything else (table names, columns, indexes) carries over unchanged.

## 3. Auth port

Today: scrypt hashes + a server session table + a `jowda_sid` cookie.

On Supabase: use Supabase Auth for signup, login and the verification email, then keep a `users` row
keyed by `auth.users.id` for the role (`customer` / `company` / `admin`). The session cookie code in
`server/auth.js` becomes dead; every route keeps its `requireUser(ctx, roles)` guard and reads the
role from the `users` row. Do not put the role in a client-editable JWT claim without a server check.

## 4. Row-level security (the part that must not be skipped)

The API enforces these rules today. On Supabase, the anon key is public, so they must also exist as
RLS policies — otherwise anyone can read every table with the browser's key.

| Table | Read | Write |
| --- | --- | --- |
| `users` | own row; admins all | own row (name, phone) only |
| `companies` | public: name, section, district, types, jobs, rating | owner (its `user_id`) and admins |
| `licences` | owner + admins see everything; public sees only `label, no, issuer, expires, review, reviewed_at` through a view — never `payload`, `doc_thumb`, `review_note` | owner inserts/updates own (forced `review='pending'`); admins set `review` |
| `requests` | the customer who created it, the delivered companies, admins. Public map: a view exposing `ref, category_id, activity, district, created_at` **where `on_map = 1 and status = 'open'`** | customer creates own; customer closes own |
| `request_targets` | the request's owner, the target company, admins | server-side only (security definer function) |
| `quotes` | the request's owner and the quoting company | the delivered company only, one per (request, company) |
| `categories` | everyone (`active = 1`); admins see all | admins only |
| `outbox` | service role only | service role only |
| `audit` | admins only | append-only; no update/delete policy at all |

The delivery rule ("who receives a request") must run as a `security definer` function or inside the
API service, never in the browser: it reads licences the caller cannot see.

## 5. Email

`server/auth.js → queueEmail()` is the only place that "sends". Replace its body with the provider
call and keep the outbox row (with `sent_at`) as the record of what was sent. Until then the
verification link is displayed in the UI only when `JOWDA_DEV=1`; make sure production runs with
`JOWDA_DEV=0` so that link disappears.

## 6. Before a real company uploads anything

1. **Registry access per issuer.** Commercial register (Ministry of Commerce), municipal licence
   (Baladi), industrial security (Ministry of Interior), civil defence. Each is an agreement plus
   credentials; without it the badge only reports what the QR on the paper says, which is what the
   pages currently state.
2. **QR payload spec per issuer**, including signature/public-key verification where the payload is a
   signed token. Otherwise the platform trusts printed text anyone can forge.
3. **Hijri/Gregorian policy**: Umm al-Qura conversion and which calendar the expiry uses.
4. **Scheduled re-checks**: a daily job that re-evaluates expiry, revokes eligibility and warns the
   company before a licence lapses. The rule already exists in `server/db.js`; it needs a cron.
5. **Storage for document photos**: today the thumbnail rides in the `licences` row (capped at 400 KB).
   On Supabase use a private Storage bucket with signed URLs, and delete the photo when the licence is
   replaced.
6. **Terms and a privacy notice** that say where the status shown to customers comes from, and that a
   document photo is stored for review.
7. **Backups**: the SQLite file is a single file — copy it daily until Postgres with PITR is in place.

## 7. Go-live checklist

- [ ] `JOWDA_DEV=0` (no dev outbox endpoint, no dev verification links)
- [ ] HTTPS only; cookies already carry `Secure` when `dev` is false
- [ ] `DB_PATH` (or Postgres URL) set from the host's environment, never committed
- [ ] `admin@jowda.test` and the seeded demo companies removed, one real admin created
- [ ] RLS policies applied and tested with the anon key
- [ ] Email provider verified on the domain (SPF/DKIM)
- [ ] Rate limits moved to the edge (the in-process map resets on restart)
- [ ] `npm test` green against the staging database
- [ ] Sitemap + Search Console after the domain resolves (Hosny wants Google indexing early)
