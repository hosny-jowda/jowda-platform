-- JOWDA platform — schema (v4 real backend)
-- Written to stay close to PostgreSQL so the same tables port to Supabase:
-- every id is TEXT (uuid), every timestamp is an ISO-8601 TEXT, booleans are INTEGER 0/1.
-- See docs/DEPLOY.md for the exact Postgres/Supabase differences.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- accounts -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,          -- stored lowercase
  pass_hash      TEXT NOT NULL,                 -- scrypt: scrypt$N$salt$hash
  role           TEXT NOT NULL CHECK (role IN ('customer','company','admin')),
  name           TEXT NOT NULL,
  phone          TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,                  -- sha256 of the cookie value
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_tokens (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL,                     -- verify | reset
  created_at TEXT NOT NULL,
  used_at    TEXT
);

-- every email the platform "sends" is recorded here. Until a mail provider is
-- configured (see docs/DEPLOY.md) nothing leaves the machine; the dev outbox
-- endpoint reads this table.
CREATE TABLE IF NOT EXISTS outbox (
  id         TEXT PRIMARY KEY,
  to_email   TEXT NOT NULL,
  subject    TEXT NOT NULL,
  body       TEXT NOT NULL,
  link       TEXT,
  created_at TEXT NOT NULL,
  sent_at    TEXT
);

-- sections (categories): data, not code. The admin adds rows; every page reads them.
CREATE TABLE IF NOT EXISTS categories (
  id           TEXT PRIMARY KEY,
  ar           TEXT NOT NULL,
  blurb        TEXT,
  types        TEXT NOT NULL,                   -- json array: ["installation","maintenance"]
  requirements TEXT NOT NULL,                   -- json {installation:[{key,ar}], maintenance:[...]}
  builtin      INTEGER NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  sort         INTEGER NOT NULL DEFAULT 100,
  created_at   TEXT NOT NULL
);

-- companies ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
  id          TEXT PRIMARY KEY,
  user_id     TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES categories(id),
  cr          TEXT,                             -- الرقم الموحد للمنشأة (١٠ أرقام تبدأ بـ ٧)
  vat         TEXT,                             -- الرقم الضريبي (ZATCA، ١٥ خانة تبدأ وتنتهي بـ ٣)
  short_address TEXT,                           -- العنوان الوطني المختصر (٤ حروف + ٤ أرقام)
  district    TEXT,
  types       TEXT NOT NULL,                    -- json array of activity types
  x           REAL,                             -- map position (percent of the map width)
  y           REAL,
  jobs        INTEGER NOT NULL DEFAULT 0,
  rating      REAL,
  created_at  TEXT NOT NULL
);

-- licences: one row per (company, kind). Re-submitting replaces the row and
-- resets the review to pending; the audit table keeps the history.
CREATE TABLE IF NOT EXISTS licences (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,                   -- cr | baladi | industrial | safety | custom-...
  label        TEXT,
  no           TEXT,
  issuer       TEXT,
  issued       TEXT,
  expires      TEXT,                            -- ISO date, NULL when the document gave none
  source       TEXT NOT NULL DEFAULT 'manual',  -- qr | manual
  payload      TEXT,                            -- raw QR payload, kept for audit
  flags        TEXT NOT NULL DEFAULT '{}',      -- json {hijri:true} {registry:true}
  doc_thumb    TEXT,                            -- small JPEG data URL of the document photo
  review       TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  review_note  TEXT,
  submitted_by TEXT REFERENCES users(id),
  submitted_at TEXT NOT NULL,
  reviewed_by  TEXT REFERENCES users(id),
  reviewed_at  TEXT,
  UNIQUE (company_id, kind)
);

-- requests -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS requests (
  id          TEXT PRIMARY KEY,
  ref         TEXT NOT NULL UNIQUE,             -- short public reference, e.g. R-1043
  user_id     TEXT NOT NULL REFERENCES users(id),
  category_id TEXT NOT NULL REFERENCES categories(id),
  activity    TEXT NOT NULL,                    -- installation | maintenance
  title       TEXT NOT NULL,
  details     TEXT,
  district    TEXT,
  audience    TEXT NOT NULL,                    -- all | picked | both
  on_map      INTEGER NOT NULL DEFAULT 1,       -- 0 = never shown on the map
  status      TEXT NOT NULL DEFAULT 'open',     -- open | closed
  created_at  TEXT NOT NULL
);

-- who the request was delivered to, and why
CREATE TABLE IF NOT EXISTS request_targets (
  request_id   TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  company_id   TEXT NOT NULL REFERENCES companies(id),
  reason       TEXT NOT NULL,                   -- broadcast | picked
  delivered_at TEXT NOT NULL,
  PRIMARY KEY (request_id, company_id)
);

CREATE TABLE IF NOT EXISTS quotes (
  id         TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  amount     REAL NOT NULL,
  note       TEXT,
  status     TEXT NOT NULL DEFAULT 'sent',      -- sent | accepted | declined
  created_at TEXT NOT NULL,
  UNIQUE (request_id, company_id)
);

-- customer ratings: one per completed request, editable by its author
CREATE TABLE IF NOT EXISTS ratings (
  id         TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  request_id TEXT NOT NULL UNIQUE REFERENCES requests(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id),
  stars      INTEGER NOT NULL,
  note       TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- messages sent from the public "تواصل معنا" form. Nothing leaves the machine;
-- the owner reads them from the admin page.
CREATE TABLE IF NOT EXISTS contact_messages (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT,
  email      TEXT,
  subject    TEXT,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  handled    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  at        TEXT NOT NULL,
  actor_id  TEXT,
  action    TEXT NOT NULL,
  entity    TEXT,
  entity_id TEXT,
  detail    TEXT
);

CREATE INDEX IF NOT EXISTS idx_companies_category ON companies(category_id);
CREATE INDEX IF NOT EXISTS idx_licences_company ON licences(company_id);
CREATE INDEX IF NOT EXISTS idx_requests_user ON requests(user_id);
CREATE INDEX IF NOT EXISTS idx_ratings_company ON ratings(company_id);
CREATE INDEX IF NOT EXISTS idx_requests_map ON requests(on_map, status);
CREATE INDEX IF NOT EXISTS idx_targets_company ON request_targets(company_id);
CREATE INDEX IF NOT EXISTS idx_quotes_request ON quotes(request_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
