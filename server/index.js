'use strict';
/* JOWDA platform — HTTP server (accounts, database, requests, approvals).
 *
 *   node server/index.js            # http://127.0.0.1:8080
 *
 * Zero runtime dependencies: node:http + node:sqlite. Static files come from
 * public/, the JSON API from /api/*. See README.md for the flows and
 * docs/DEPLOY.md for what has to change before this faces the public.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const dbm = require('./db');
const auth = require('./auth');
const { seed, DEMO_PASSWORD } = require('./seed');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY = 3 * 1024 * 1024;          // 3 MB: a scanned-document thumbnail fits easily
const SESSION_COOKIE = 'jowda_sid';

const DISTRICTS = {
  'العليا': { x: 38, y: 40 },
  'الملقا': { x: 66, y: 22 },
  'حطين': { x: 20, y: 44 },
  'الياسمين': { x: 76, y: 44 },
  'النخيل': { x: 46, y: 78 },
  'الصحافة': { x: 16, y: 78 },
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/* ---------- small helpers ---------- */

class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const bad = (message, extra) => new HttpError(400, 'invalid', message, extra);
const forbidden = (message = 'مش مسموح') => new HttpError(403, 'forbidden', message);
const notFound = (message = 'مش موجود') => new HttpError(404, 'not_found', message);

function str(value, { min = 1, max = 400, field = 'الحقل', required = true } = {}) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) {
    if (required) throw bad(`${field} مطلوب`);
    return null;
  }
  if (v.length < min) throw bad(`${field} قصير جدًا`);
  if (v.length > max) throw bad(`${field} طويل جدًا`);
  return v;
}

function email(value) {
  const v = String(value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw bad('البريد الإلكتروني مش صحيح');
  return v;
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

/* الرقم الموحد للمنشأة: عشرة أرقام تبدأ بـ ٧ (قرار مجلس الوزراء ٢٢٥، تعميم ساما 42007290) */
function unifiedNumber(value) {
  const raw = String(value == null ? '' : value).replace(/[\s-]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!raw) return null;
  if (!/^7\d{9}$/.test(raw)) throw bad('الرقم الموحد لازم يكون ١٠ أرقام ويبدأ بـ ٧');
  return raw;
}

/* الرقم الضريبي: ١٥ خانة تبدأ وتنتهي بـ ٣ (دليل الفوترة الإلكترونية — هيئة الزكاة والضريبة والجمارك) */
function vatNumber(value) {
  const raw = String(value == null ? '' : value).replace(/[\s-]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!raw) return null;
  if (!/^3\d{13}3$/.test(raw)) throw bad('الرقم الضريبي لازم يكون ١٥ رقم ويبدأ وينتهي بـ ٣');
  return raw;
}

/* العنوان الوطني المختصر: ٤ حروف إنجليزية + ٤ أرقام (البريد السعودي — سبل) */
function shortAddress(value) {
  const raw = String(value == null ? '' : value).replace(/\s/g, '').toUpperCase();
  if (!raw) return null;
  if (!/^[A-Z]{4}\d{4}$/.test(raw)) throw bad('العنوان المختصر ٤ حروف إنجليزية بعدها ٤ أرقام — زي RRRD2929');
  return raw;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'too_large', 'الطلب كبير جدًا'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(bad('JSON غير صحيح')); }
    });
    req.on('error', reject);
  });
}

function json(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

function districtPoint(name) {
  const key = Object.keys(DISTRICTS).find((k) => name && name.includes(k));
  return key ? DISTRICTS[key] : { x: 50, y: 50 };
}

/* ---------- app ---------- */

function createApp({ db, dev = false, trial = false, hosted = false, log = console }) {
  /* A hosted trial is a display demo: its database resets on every deploy, so no
     visitor may create records in it. Only the owner (role admin) can write, and
     auth flows stay open so he can sign in. A tester code can open it on request. */
  const trialLocked = hosted && trial;
  const trialCode = process.env.JOWDA_TRIAL_CODE || '';
  const WRITE_EXEMPT = new Set(['/api/auth/login', '/api/auth/logout', '/api/auth/verify', '/api/auth/resend', '/api/owner/setup']);
  const loginAttempts = new Map();   // ip -> {count, resetAt}

  function setSessionCookie(res, session) {
    const parts = [
      `${SESSION_COOKIE}=${session.token}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${session.maxAge}`,
    ];
    if (!dev) parts.push('Secure');           // local http only in dev; production is https-only
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  function clearSessionCookie(res) {
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  }

  function currentUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    return auth.sessionUser(db, cookies[SESSION_COOKIE]);
  }

  function requireUser(ctx, roles) {
    if (!ctx.user) throw new HttpError(401, 'auth', 'لازم تسجّل دخول الأول');
    if (roles && !roles.includes(ctx.user.role)) throw forbidden('الدور ده مش مسموح للعملية');
    return ctx.user;
  }

  function requireVerified(user) {
    if (!user.email_verified) {
      throw new HttpError(403, 'unverified', 'أكّد بريدك الإلكتروني الأول');
    }
  }

  function myCompany(user) {
    const company = db.prepare('SELECT * FROM companies WHERE user_id = ?').get(user.id);
    if (!company) throw notFound('مفيش شركة مرتبطة بالحساب ده');
    return company;
  }

  function checkOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return;                        // same-origin form posts and curl have none
    const host = req.headers.host;
    let originHost;
    try { originHost = new URL(origin).host; } catch (e) { throw forbidden('أصل الطلب غير معروف'); }
    if (originHost !== host) throw forbidden('أصل الطلب لا يطابق الموقع');
  }

  function rateLimit(req, bucket, limit, windowMs) {
    const ip = req.socket.remoteAddress || 'unknown';
    const key = bucket + ':' + ip;
    const now = Date.now();
    const entry = loginAttempts.get(key);
    if (!entry || entry.resetAt < now) {
      loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    entry.count += 1;
    if (entry.count > limit) throw new HttpError(429, 'rate_limited', 'محاولات كتير — جرّب بعد شوية');
  }

  /* ---------- serialisers that need the request context ---------- */

  function requestSummary(row, { includeCustomer = false } = {}) {
    const category = dbm.getCategory(db, row.category_id);
    const targets = db.prepare(
      'SELECT t.company_id, t.reason, c.name FROM request_targets t JOIN companies c ON c.id = t.company_id WHERE t.request_id = ?'
    ).all(row.id);
    const quotes = db.prepare(
      'SELECT q.*, c.name AS company_name FROM quotes q JOIN companies c ON c.id = q.company_id WHERE q.request_id = ? ORDER BY q.amount'
    ).all(row.id);
    const out = {
      id: row.id,
      ref: row.ref,
      category: row.category_id,
      categoryName: category ? category.ar : row.category_id,
      activity: row.activity,
      title: row.title,
      details: row.details,
      district: row.district,
      audience: row.audience,
      onMap: !!row.on_map,
      status: row.status,
      createdAt: row.created_at,
      deliveredCount: targets.length,
      targets: targets.map((t) => ({ companyId: t.company_id, name: t.name, reason: t.reason })),
      quotes: quotes.map((q) => ({
        id: q.id, companyId: q.company_id, companyName: q.company_name,
        amount: q.amount, note: q.note, status: q.status, createdAt: q.created_at,
      })),
    };
    if (includeCustomer) {
      const customer = db.prepare('SELECT name, phone, email FROM users WHERE id = ?').get(row.user_id);
      out.customer = customer ? { name: customer.name, phone: customer.phone, email: customer.email } : null;
    }
    return out;
  }

  /* ---------- routes ---------- */

  const routes = [];
  const route = (method, pattern, handler, opts = {}) => {
    routes.push({ method, pattern, handler, opts });
  };

  /* -- health / categories -- */

  route('GET', /^\/api\/health$/, async () => ({
    ok: true, version: '4.0.0', dev, trialLocked, time: dbm.nowIso(),
  }));

  route('GET', /^\/api\/categories$/, async () => ({
    categories: dbm.listCategories(db).map((c) => ({
      ...c,
      companyCount: db.prepare('SELECT COUNT(*) AS n FROM companies WHERE category_id = ?').get(c.id).n,
    })),
  }));

  /* -- companies (public) -- */

  route('GET', /^\/api\/companies$/, async (ctx) => {
    const categoryId = ctx.query.get('category');
    const activity = ctx.query.get('activity');
    let rows = db.prepare('SELECT * FROM companies ORDER BY name').all();
    rows = rows.filter((c) => db.prepare('SELECT COUNT(*) AS n FROM licences WHERE company_id = ?').get(c.id).n > 0);
    if (categoryId && categoryId !== 'all') rows = rows.filter((c) => c.category_id === categoryId);
    const now = new Date();
    let companies = rows.map((c) => dbm.companyToApi(db, c, { now }));
    if (activity && activity !== 'all') {
      companies = companies.filter((c) => c.types.includes(activity));
    }
    return { companies, total: companies.length };
  });

  route('GET', /^\/api\/companies\/([^/]+)$/, async (ctx, m) => {
    const row = db.prepare('SELECT * FROM companies WHERE id = ?').get(m[1]);
    if (!row) throw notFound('الشركة مش موجودة');
    return {
      company: dbm.companyToApi(db, row, { now: new Date() }),
      reviews: dbm.companyReviews(db, row.id),
    };
  });

  /* -- map: public request pins (no customer data, no details) -- */

  route('GET', /^\/api\/map\/requests$/, async (ctx) => {
    const categoryId = ctx.query.get('category');
    let rows = db.prepare("SELECT * FROM requests WHERE on_map = 1 AND status = 'open' ORDER BY created_at DESC").all();
    if (categoryId && categoryId !== 'all') rows = rows.filter((r) => r.category_id === categoryId);
    const pins = rows.map((r) => {
      const category = dbm.getCategory(db, r.category_id);
      const pt = districtPoint(r.district);
      return {
        ref: r.ref,
        category: r.category_id,
        categoryName: category ? category.ar : r.category_id,
        activity: r.activity,
        district: r.district,
        x: Math.max(6, Math.min(94, pt.x - 4)),
        y: Math.max(8, Math.min(92, pt.y + 9)),
        createdAt: r.created_at,
      };
    });
    return { pins };
  });

  /* -- auth -- */

  route('POST', /^\/api\/auth\/signup$/, async (ctx) => {
    rateLimit(ctx.req, 'signup', 20, 3600_000);
    const body = ctx.body;
    const role = body.role === 'company' ? 'company' : body.role === 'customer' ? 'customer' : null;
    if (!role) throw bad('نوع الحساب مطلوب');
    const name = str(body.name, { field: 'الاسم', max: 120 });
    const mail = email(body.email);
    const password = String(body.password || '');
    if (password.length < 8) throw bad('كلمة المرور لازم ٨ أحرف على الأقل');
    const phone = str(body.phone, { field: 'الجوال', max: 30, required: false });
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(mail)) throw bad('البريد ده مسجّل بالفعل');

    let companyDraft = null;
    if (role === 'company') {
      const c = body.company || {};
      const category = dbm.getCategory(db, c.categoryId);
      if (!category) throw bad('اختار قسم صحيح');
      /* 'both' means the company works in installation and maintenance: it holds
         both licence sets and receives both request types */
      const both = c.activityType === 'both';
      const activity = both ? category.types[0] : (category.types.includes(c.activityType) ? c.activityType : category.types[0]);
      const activityTypes = both ? category.types.slice() : [activity];
      companyDraft = {
        name: str(c.name || name, { field: 'اسم الشركة', max: 160 }),
        categoryId: category.id,
        activityType: activity,
        activityTypes,
        cr: unifiedNumber(c.cr),
        vat: vatNumber(c.vat),
        shortAddress: shortAddress(c.shortAddress),
        documents: Array.isArray(c.documents) ? c.documents.slice(0, 12) : [],
        district: str(c.district, { field: 'الحي', max: 80, required: false }) || 'العليا',
      };
    }

    const userId = dbm.uid('usr');
    db.prepare('INSERT INTO users (id, email, pass_hash, role, name, phone, email_verified, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(userId, mail, auth.hashPassword(password), role, name, phone, 0, dbm.nowIso());

    let companyId = null;
    if (companyDraft) {
      companyId = dbm.uid('cmp');
      const pt = districtPoint(companyDraft.district);
      db.prepare('INSERT INTO companies (id, user_id, name, category_id, cr, vat, short_address, district, types, x, y, jobs, rating, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(companyId, userId, companyDraft.name, companyDraft.categoryId, companyDraft.cr, companyDraft.vat, companyDraft.shortAddress, companyDraft.district,
          JSON.stringify(companyDraft.activityTypes || [companyDraft.activityType]), pt.x, pt.y, 0, null, dbm.nowIso());

      /* documents attached during signup: one slot per required licence, each lands in the
         admin queue on its own, pending review, exactly like a later upload */
      const allowedKinds = new Map();
      const cat = dbm.getCategory(db, companyDraft.categoryId);
      const acts = companyDraft.activityTypes || [companyDraft.activityType];
      acts.forEach((a) => ((cat && cat.requirements && cat.requirements[a]) || []).forEach((r) => allowedKinds.set(r.key, r.ar)));
      const docs = Array.isArray(companyDraft.documents) ? companyDraft.documents : [];
      const at = dbm.nowIso();
      for (const doc of docs) {
        const kind = String((doc && doc.kind) || '');
        if (!allowedKinds.has(kind)) continue;
        const thumb = typeof doc.docThumb === 'string' && doc.docThumb.startsWith('data:image/') && doc.docThumb.length < 400_000 ? doc.docThumb : null;
        if (!thumb) continue;
        const expires = doc.expires && /^\d{4}-\d{2}-\d{2}$/.test(String(doc.expires).slice(0, 10)) ? String(doc.expires).slice(0, 10) : null;
        db.prepare(`INSERT INTO licences (id, company_id, kind, label, no, issuer, issued, expires, source, payload, flags, doc_thumb, review, review_note, submitted_by, submitted_at, reviewed_by, reviewed_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(dbm.uid('lic'), companyId, kind, allowedKinds.get(kind),
            str(doc.no, { field: 'رقم الرخصة', max: 80, required: false }),
            str(doc.issuer, { field: 'الجهة المُصدِرة', max: 120, required: false }),
            null, expires, 'manual', null, '{}', thumb, 'pending', null, userId, at, null, null);
      }
    }

    const token = auth.issueEmailToken(db, userId, 'verify');
    const link = `/verify.html?token=${token}`;
    auth.queueEmail(db, {
      to: mail,
      subject: 'أكّد بريدك — جودة',
      body: `أهلًا ${name}، أكّد بريدك عشان تقدر تنشر طلباتك أو ترفع تراخيص شركتك. الرابط صالح ٧ أيام.`,
      link,
    });
    dbm.audit(db, { actorId: userId, action: 'signup', entity: 'user', entityId: userId, detail: { role, companyId } });

    const session = auth.createSession(db, userId);
    setSessionCookie(ctx.res, session);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return {
      user: auth.publicUser(user),
      company: companyId ? dbm.companyToApi(db, db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId), { now: new Date(), includePrivate: true }) : null,
      devVerifyLink: dev || trial ? link : undefined,
    };
  });

  route('POST', /^\/api\/auth\/login$/, async (ctx) => {
    rateLimit(ctx.req, 'login', 15, 300_000);
    const mail = email(ctx.body.email);
    const password = String(ctx.body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(mail);
    if (!user || !auth.verifyPassword(password, user.pass_hash)) {
      throw new HttpError(401, 'bad_credentials', 'البريد أو كلمة المرور غير صحيحة');
    }
    const session = auth.createSession(db, user.id);
    setSessionCookie(ctx.res, session);
    const company = db.prepare('SELECT * FROM companies WHERE user_id = ?').get(user.id);
    return {
      user: auth.publicUser(user),
      company: company ? dbm.companyToApi(db, company, { now: new Date(), includePrivate: true }) : null,
    };
  });

  route('POST', /^\/api\/auth\/logout$/, async (ctx) => {
    const cookies = parseCookies(ctx.req.headers.cookie);
    auth.destroySession(db, cookies[SESSION_COOKIE]);
    clearSessionCookie(ctx.res);
    return { ok: true };
  });

  route('GET', /^\/api\/me$/, async (ctx) => {
    if (!ctx.user) return { user: null, company: null };
    const company = db.prepare('SELECT * FROM companies WHERE user_id = ?').get(ctx.user.id);
    return {
      user: auth.publicUser(ctx.user),
      company: company ? dbm.companyToApi(db, company, { now: new Date(), includePrivate: true }) : null,
    };
  });

  route('POST', /^\/api\/auth\/verify$/, async (ctx) => {
    const token = str(ctx.body.token, { field: 'الرمز', max: 200 });
    const user = auth.consumeEmailToken(db, token, 'verify');
    if (!user) throw bad('الرابط غير صحيح أو مستخدم قبل كده');
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
    dbm.audit(db, { actorId: user.id, action: 'email_verified', entity: 'user', entityId: user.id });
    return { ok: true, user: auth.publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) };
  });

  route('POST', /^\/api\/auth\/resend$/, async (ctx) => {
    const user = requireUser(ctx);
    if (user.email_verified) return { ok: true, alreadyVerified: true };
    rateLimit(ctx.req, 'resend', 5, 3600_000);
    const token = auth.issueEmailToken(db, user.id, 'verify');
    const link = `/verify.html?token=${token}`;
    auth.queueEmail(db, { to: user.email, subject: 'تأكيد البريد — جودة', body: 'رابط تأكيد جديد.', link });
    return { ok: true, devVerifyLink: dev || trial ? link : undefined };
  });

  /* -- dev only: read the outbox instead of a mail provider -- */

  if (dev) {
    route('GET', /^\/api\/dev\/outbox$/, async (ctx) => {
      const to = ctx.query.get('to');
      const rows = to
        ? db.prepare('SELECT * FROM outbox WHERE to_email = ? ORDER BY created_at DESC LIMIT 20').all(to)
        : db.prepare('SELECT * FROM outbox ORDER BY created_at DESC LIMIT 50').all();
      return { messages: rows };
    });
  }

  /* -- customer: requests -- */

  route('POST', /^\/api\/requests$/, async (ctx) => {
    const user = requireUser(ctx, ['customer', 'admin']);
    requireVerified(user);
    const body = ctx.body;
    const category = dbm.getCategory(db, body.categoryId);
    if (!category) throw bad('اختار قسم صحيح');
    const activity = category.types.includes(body.activity) ? body.activity : category.types[0];
    const audience = ['all', 'picked', 'both'].includes(body.audience) ? body.audience : 'all';
    const title = str(body.title, { field: 'تفاصيل الطلب', max: 200 });
    const district = str(body.district, { field: 'الحي', max: 80, required: false }) || 'العليا';
    const onMap = body.onMap === undefined ? true : !!body.onMap;
    const pickedIds = Array.isArray(body.companyIds) ? [...new Set(body.companyIds.map(String))] : [];
    if ((audience === 'picked' || audience === 'both') && pickedIds.length === 0) {
      throw bad('اختار شركة واحدة على الأقل', { field: 'companyIds' });
    }

    /* who is eligible, computed from the licences on file right now */
    const candidates = db.prepare('SELECT * FROM companies WHERE category_id = ?').all(category.id)
      .filter((c) => dbm.parseJson(c.types, []).includes(activity));
    const eligible = candidates.filter((c) => {
      const comp = dbm.compliance(c, category, activity, dbm.companyLicences(db, c.id), new Date());
      return comp.eligible;
    });
    const eligibleIds = new Set(eligible.map((c) => c.id));

    const ineligiblePicks = pickedIds.filter((id) => !eligibleIds.has(id));
    if (ineligiblePicks.length && (audience === 'picked')) {
      const names = ineligiblePicks.map((id) => {
        const c = candidates.find((x) => x.id === id);
        return c ? c.name : id;
      });
      throw bad('فيه شركات مش مؤهّلة في اختيارك: ' + names.join('، '), { field: 'companyIds', ineligible: ineligiblePicks });
    }
    const validPicks = pickedIds.filter((id) => eligibleIds.has(id));

    const delivered = new Map();
    if (audience === 'all' || audience === 'both') {
      eligible.forEach((c) => delivered.set(c.id, 'broadcast'));
    }
    if (audience === 'picked' || audience === 'both') {
      validPicks.forEach((id) => delivered.set(id, delivered.get(id) === 'broadcast' ? 'broadcast' : 'picked'));
    }

    const id = dbm.uid('req');
    const ref = dbm.nextRequestRef(db);
    const at = dbm.nowIso();
    db.prepare('INSERT INTO requests (id, ref, user_id, category_id, activity, title, details, district, audience, on_map, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, ref, user.id, category.id, activity, title, str(body.details, { field: 'ملاحظات', max: 2000, required: false }), district, audience, onMap ? 1 : 0, 'open', at);
    const insTarget = db.prepare('INSERT INTO request_targets (request_id, company_id, reason, delivered_at) VALUES (?,?,?,?)');
    for (const [companyId, reason] of delivered) insTarget.run(id, companyId, reason, at);
    dbm.audit(db, {
      actorId: user.id, action: 'request_created', entity: 'request', entityId: id,
      detail: { ref, category: category.id, activity, audience, onMap, delivered: delivered.size },
    });

    const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
    return { request: requestSummary(row), delivered: delivered.size, eligibleTotal: eligible.length };
  });

  route('GET', /^\/api\/requests$/, async (ctx) => {
    const user = requireUser(ctx, ['customer', 'admin']);
    const rows = db.prepare('SELECT * FROM requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(user.id);
    return { requests: rows.map((r) => requestSummary(r)) };
  });

  route('GET', /^\/api\/requests\/([^/]+)$/, async (ctx, m) => {
    const user = requireUser(ctx, ['customer', 'admin']);
    const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(m[1]);
    if (!row) throw notFound('الطلب مش موجود');
    if (row.user_id !== user.id && user.role !== 'admin') throw forbidden('الطلب ده مش بتاعك');
    return { request: requestSummary(row) };
  });

  /* the customer picks one quote: it is accepted, the rest are declined, and the
     request closes. One action, one record of who won the job. */
  route('POST', /^\/api\/requests\/([^/]+)\/quotes\/([^/]+)\/accept$/, async (ctx, m) => {
    const user = requireUser(ctx, ['customer', 'admin']);
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(m[1]);
    if (!request) throw notFound('الطلب مش موجود');
    if (request.user_id !== user.id && user.role !== 'admin') throw forbidden('الطلب ده مش بتاعك');
    if (request.status !== 'open') throw bad('الطلب مقفول');
    const quote = db.prepare('SELECT * FROM quotes WHERE id = ? AND request_id = ?').get(m[2], request.id);
    if (!quote) throw notFound('العرض مش موجود');
    db.prepare("UPDATE quotes SET status = 'accepted' WHERE id = ?").run(quote.id);
    db.prepare("UPDATE quotes SET status = 'declined' WHERE request_id = ? AND id <> ?").run(request.id, quote.id);
    db.prepare("UPDATE requests SET status = 'closed' WHERE id = ?").run(request.id);
    dbm.audit(db, {
      actorId: user.id, action: 'quote_accepted', entity: 'request', entityId: request.id,
      detail: { quoteId: quote.id, companyId: quote.company_id, amount: quote.amount },
    });
    return { request: requestSummary(db.prepare('SELECT * FROM requests WHERE id = ?').get(request.id)) };
  });

  /* a customer rates the company that did the job: only with a completed request
     where that company's quote was accepted, one rating per request, editable. */
  route('POST', /^\/api\/ratings$/, async (ctx) => {
    const user = requireUser(ctx, ['customer', 'admin']);
    const body = ctx.body;
    const requestId = String(body.requestId || '');
    const stars = Number(body.stars);
    const note = String(body.note || '').trim().slice(0, 500);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw bad('التقييم من ١ لـ ٥ نجوم');
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
    if (!request) throw notFound('الطلب مش موجود');
    if (request.user_id !== user.id) throw forbidden('الطلب ده مش بتاعك');
    if (request.status !== 'closed') throw bad('تقييم الشركة بيتاح بعد ما الطلب يخلص');
    const quote = db.prepare("SELECT * FROM quotes WHERE request_id = ? AND status = 'accepted'").get(request.id);
    if (!quote) throw bad('مفيش شركة معتمدة على الطلب ده');
    const now = new Date().toISOString();
    const existing = db.prepare('SELECT * FROM ratings WHERE request_id = ?').get(request.id);
    if (existing) {
      db.prepare('UPDATE ratings SET stars = ?, note = ?, updated_at = ? WHERE id = ?').run(stars, note, now, existing.id);
    } else {
      db.prepare('INSERT INTO ratings (id, company_id, request_id, user_id, stars, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(dbm.uid('rat'), quote.company_id, request.id, user.id, stars, note, now, now);
    }
    dbm.audit(db, { actorId: user.id, action: existing ? 'rating_updated' : 'rating_created', entity: 'company', entityId: quote.company_id, detail: { requestId: request.id, stars } });
    const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(quote.company_id);
    return {
      company: company ? dbm.companyToApi(db, company, { now: new Date() }) : null,
      reviews: dbm.companyReviews(db, quote.company_id),
    };
  });

  route('POST', /^\/api\/requests\/([^/]+)\/close$/, async (ctx, m) => {
    const user = requireUser(ctx, ['customer', 'admin']);
    const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(m[1]);
    if (!row) throw notFound('الطلب مش موجود');
    if (row.user_id !== user.id && user.role !== 'admin') throw forbidden('الطلب ده مش بتاعك');
    db.prepare("UPDATE requests SET status = 'closed' WHERE id = ?").run(row.id);
    dbm.audit(db, { actorId: user.id, action: 'request_closed', entity: 'request', entityId: row.id });
    return { request: requestSummary(db.prepare('SELECT * FROM requests WHERE id = ?').get(row.id)) };
  });

  /* -- company -- */

  route('GET', /^\/api\/company$/, async (ctx) => {
    const user = requireUser(ctx, ['company']);
    const company = myCompany(user);
    const api = dbm.companyToApi(db, company, { now: new Date(), includePrivate: true });
    const category = dbm.getCategory(db, company.category_id);
    api.requirements = category ? category.requirements : {};
    api.category = api.category;
    return { company: api };
  });

  route('PATCH', /^\/api\/company$/, async (ctx) => {
    const user = requireUser(ctx, ['company']);
    const company = myCompany(user);
    const body = ctx.body;
    const fields = [];
    const values = [];
    if (body.name !== undefined) { fields.push('name = ?'); values.push(str(body.name, { field: 'اسم الشركة', max: 160 })); }
    if (body.cr !== undefined) { fields.push('cr = ?'); values.push(unifiedNumber(body.cr)); }
    if (body.vat !== undefined) { fields.push('vat = ?'); values.push(vatNumber(body.vat)); }
    if (body.shortAddress !== undefined) { fields.push('short_address = ?'); values.push(shortAddress(body.shortAddress)); }
    if (body.district !== undefined) {
      const district = str(body.district, { field: 'الحي', max: 80, required: false }) || company.district;
      const pt = districtPoint(district);
      fields.push('district = ?', 'x = ?', 'y = ?');
      values.push(district, pt.x, pt.y);
    }
    if (body.types !== undefined) {
      const category = dbm.getCategory(db, company.category_id);
      const types = (Array.isArray(body.types) ? body.types : []).filter((t) => category.types.includes(t));
      if (!types.length) throw bad('اختار نوع نشاط واحد على الأقل');
      fields.push('types = ?'); values.push(JSON.stringify(types));
    }
    if (!fields.length) return { company: dbm.companyToApi(db, company, { now: new Date(), includePrivate: true }) };
    db.prepare(`UPDATE companies SET ${fields.join(', ')} WHERE id = ?`).run(...values, company.id);
    dbm.audit(db, { actorId: user.id, action: 'company_updated', entity: 'company', entityId: company.id, detail: body });
    return { company: dbm.companyToApi(db, db.prepare('SELECT * FROM companies WHERE id = ?').get(company.id), { now: new Date(), includePrivate: true }) };
  });

  route('POST', /^\/api\/company\/licences$/, async (ctx) => {
    const user = requireUser(ctx, ['company']);
    requireVerified(user);
    const company = myCompany(user);
    const body = ctx.body;
    const category = dbm.getCategory(db, company.category_id);
    const allowed = new Set();
    Object.values(category.requirements || {}).forEach((list) => list.forEach((r) => allowed.add(r.key)));
    const kind = str(body.kind, { field: 'نوع المستند', max: 60 });
    if (!allowed.has(kind)) throw bad('نوع المستند مش مطلوب في قسم شركتك');
    const label = (Object.values(category.requirements || {}).flat().find((r) => r.key === kind) || {}).ar || kind;

    const expires = body.expires ? String(body.expires).slice(0, 10) : null;
    if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw bad('تاريخ الانتهاء غير صحيح');
    const flags = body.flags && typeof body.flags === 'object' ? body.flags : {};
    const thumb = typeof body.docThumb === 'string' && body.docThumb.startsWith('data:image/') && body.docThumb.length < 400_000
      ? body.docThumb : null;

    const existing = db.prepare('SELECT * FROM licences WHERE company_id = ? AND kind = ?').get(company.id, kind);
    const at = dbm.nowIso();
    const values = [
      label,
      str(body.no, { field: 'رقم الرخصة', max: 80, required: false }),
      str(body.issuer, { field: 'الجهة المُصدِرة', max: 120, required: false }),
      body.issued ? String(body.issued).slice(0, 10) : null,
      expires,
      body.source === 'qr' ? 'qr' : 'manual',
      typeof body.payload === 'string' ? body.payload.slice(0, 4000) : null,
      JSON.stringify(flags),
      thumb,
      'pending',
      user.id,
      at,
    ];
    if (existing) {
      db.prepare(`UPDATE licences SET label=?, no=?, issuer=?, issued=?, expires=?, source=?, payload=?, flags=?, doc_thumb=?,
                  review=?, review_note=NULL, submitted_by=?, submitted_at=?, reviewed_by=NULL, reviewed_at=NULL WHERE id = ?`)
        .run(...values, existing.id);
      dbm.audit(db, { actorId: user.id, action: 'licence_resubmitted', entity: 'licence', entityId: existing.id, detail: { kind, previousReview: existing.review } });
    } else {
      db.prepare(`INSERT INTO licences (id, company_id, kind, label, no, issuer, issued, expires, source, payload, flags, doc_thumb, review, submitted_by, submitted_at)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(dbm.uid('lic'), company.id, kind, ...values);
      dbm.audit(db, { actorId: user.id, action: 'licence_submitted', entity: 'company', entityId: company.id, detail: { kind } });
    }
    const fresh = db.prepare('SELECT * FROM companies WHERE id = ?').get(company.id);
    return { company: dbm.companyToApi(db, fresh, { now: new Date(), includePrivate: true }) };
  });

  route('GET', /^\/api\/company\/requests$/, async (ctx) => {
    const user = requireUser(ctx, ['company']);
    const company = myCompany(user);
    const rows = db.prepare(
      `SELECT r.* FROM requests r JOIN request_targets t ON t.request_id = r.id
       WHERE t.company_id = ? ORDER BY r.created_at DESC LIMIT 100`
    ).all(company.id);
    const quotes = db.prepare('SELECT * FROM quotes WHERE company_id = ?').all(company.id);
    const byRequest = new Map(quotes.map((q) => [q.request_id, q]));
    const badge = dbm.overallBadge(company, dbm.getCategory(db, company.category_id), dbm.companyLicences(db, company.id), new Date());
    return {
      eligible: badge.code === 'ok',
      badge,
      requests: rows.map((r) => {
        const summary = requestSummary(r, { includeCustomer: true });
        const mine = byRequest.get(r.id);
        summary.myQuote = mine ? { id: mine.id, amount: mine.amount, note: mine.note, status: mine.status, createdAt: mine.created_at } : null;
        return summary;
      }),
    };
  });

  route('POST', /^\/api\/company\/requests\/([^/]+)\/quote$/, async (ctx, m) => {
    const user = requireUser(ctx, ['company']);
    requireVerified(user);
    const company = myCompany(user);
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(m[1]);
    if (!request) throw notFound('الطلب مش موجود');
    const target = db.prepare('SELECT * FROM request_targets WHERE request_id = ? AND company_id = ?').get(request.id, company.id);
    if (!target) throw forbidden('الطلب ده مش اتبعت لشركتك');
    if (request.status !== 'open') throw bad('الطلب مقفول');
    const amount = Number(ctx.body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw bad('السعر غير صحيح');
    if (amount > 100_000_000) throw bad('السعر كبير جدًا');
    const note = str(ctx.body.note, { field: 'تفاصيل العرض', max: 1000, required: false });
    const existing = db.prepare('SELECT * FROM quotes WHERE request_id = ? AND company_id = ?').get(request.id, company.id);
    const at = dbm.nowIso();
    if (existing) {
      if (existing.status === 'accepted') throw bad('العرض اتقبل — مينفعش يتعدل');
      db.prepare('UPDATE quotes SET amount = ?, note = ?, created_at = ? WHERE id = ?').run(amount, note, at, existing.id);
    } else {
      db.prepare('INSERT INTO quotes (id, request_id, company_id, amount, note, status, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(dbm.uid('qte'), request.id, company.id, amount, note, 'sent', at);
    }
    dbm.audit(db, { actorId: user.id, action: 'quote_sent', entity: 'request', entityId: request.id, detail: { amount } });
    const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(request.id);
    const summary = requestSummary(row, { includeCustomer: true });
    const mine = db.prepare('SELECT * FROM quotes WHERE request_id = ? AND company_id = ?').get(request.id, company.id);
    summary.myQuote = { id: mine.id, amount: mine.amount, note: mine.note, status: mine.status, createdAt: mine.created_at };
    return { request: summary };
  });

  /* -- public: the contact form -- */

  route('POST', /^\/api\/contact$/, async (ctx) => {
    const b = ctx.body || {};
    const name = str(b.name, { field: 'الاسم', max: 80 });
    const body = str(b.body, { field: 'الرسالة', max: 2000, min: 5 });
    const phone = str(b.phone, { field: 'الجوال', max: 20, required: false });
    const mail = str(b.email, { field: 'البريد', max: 120, required: false });
    const subject = str(b.subject, { field: 'الموضوع', max: 120, required: false });
    if (!phone && !mail) throw bad('اكتب رقم جوال أو بريد عشان نقدر نرد عليك', { field: 'phone' });
    const id = dbm.uid('msg');
    db.prepare('INSERT INTO contact_messages (id, name, phone, email, subject, body, created_at, handled) VALUES (?,?,?,?,?,?,?,0)')
      .run(id, name, phone, mail, subject, body, dbm.nowIso());
    dbm.audit(db, { action: 'contact_message', entity: 'contact_message', entityId: id });
    return { ok: true, id };
  });

  route('GET', /^\/api\/admin\/contact$/, async (ctx) => {
    requireUser(ctx, ['admin']);
    const rows = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 100').all();
    return { messages: rows.map((m) => ({ id: m.id, name: m.name, phone: m.phone, email: m.email, subject: m.subject, body: m.body, createdAt: m.created_at, handled: !!m.handled })) };
  });

  /* -- admin -- */

  route('GET', /^\/api\/admin\/summary$/, async (ctx) => {
    requireUser(ctx, ['admin']);
    const count = (sql, ...args) => db.prepare(sql).get(...args).n;
    return {
      pendingLicences: count("SELECT COUNT(*) AS n FROM licences WHERE review = 'pending'"),
      companies: count('SELECT COUNT(*) AS n FROM companies'),
      eligibleCompanies: db.prepare('SELECT * FROM companies').all().filter((c) =>
        dbm.overallBadge(c, dbm.getCategory(db, c.category_id), dbm.companyLicences(db, c.id), new Date()).code === 'ok').length,
      openRequests: count("SELECT COUNT(*) AS n FROM requests WHERE status = 'open'"),
      requestsOnMap: count("SELECT COUNT(*) AS n FROM requests WHERE status = 'open' AND on_map = 1"),
      categories: count('SELECT COUNT(*) AS n FROM categories WHERE active = 1'),
      customers: count("SELECT COUNT(*) AS n FROM users WHERE role = 'customer'"),
      unverified: count('SELECT COUNT(*) AS n FROM users WHERE email_verified = 0'),
    };
  });

  route('GET', /^\/api\/admin\/licences$/, async (ctx) => {
    requireUser(ctx, ['admin']);
    const review = ctx.query.get('review');
    let rows = db.prepare('SELECT * FROM licences ORDER BY submitted_at DESC LIMIT 300').all();
    if (review && review !== 'all') rows = rows.filter((l) => l.review === review);
    const items = rows.map((l) => {
      const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(l.company_id);
      const category = company ? dbm.getCategory(db, company.category_id) : null;
      const submitter = l.submitted_by ? db.prepare('SELECT name, email FROM users WHERE id = ?').get(l.submitted_by) : null;
      return {
        ...dbm.licenceToApi(l, new Date(), { includePrivate: true }),
        company: company ? { id: company.id, name: company.name, category: category ? category.ar : null, cr: company.cr, types: dbm.parseJson(company.types, []) } : null,
        submittedBy: submitter ? submitter.name : null,
      };
    });
    return { items, counts: {
      pending: db.prepare("SELECT COUNT(*) AS n FROM licences WHERE review = 'pending'").get().n,
      approved: db.prepare("SELECT COUNT(*) AS n FROM licences WHERE review = 'approved'").get().n,
      rejected: db.prepare("SELECT COUNT(*) AS n FROM licences WHERE review = 'rejected'").get().n,
    } };
  });

  route('POST', /^\/api\/admin\/licences\/([^/]+)\/review$/, async (ctx, m) => {
    const admin = requireUser(ctx, ['admin']);
    const licence = db.prepare('SELECT * FROM licences WHERE id = ?').get(m[1]);
    if (!licence) throw notFound('المستند مش موجود');
    const decision = ctx.body.decision;
    if (!['approved', 'rejected'].includes(decision)) throw bad('القرار غير صحيح');
    const note = str(ctx.body.note, { field: 'ملاحظة', max: 500, required: false });
    db.prepare('UPDATE licences SET review = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?')
      .run(decision, note, admin.id, dbm.nowIso(), licence.id);
    dbm.audit(db, { actorId: admin.id, action: 'licence_' + decision, entity: 'licence', entityId: licence.id, detail: { note, companyId: licence.company_id } });
    const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(licence.company_id);
    return {
      company: company ? dbm.companyToApi(db, company, { now: new Date(), includePrivate: true }) : null,
      licence: dbm.licenceToApi(db.prepare('SELECT * FROM licences WHERE id = ?').get(licence.id), new Date(), { includePrivate: true }),
    };
  });

  route('GET', /^\/api\/admin\/companies$/, async (ctx) => {
    requireUser(ctx, ['admin']);
    const rows = db.prepare('SELECT * FROM companies ORDER BY name').all();
    return { companies: rows.map((c) => dbm.companyToApi(db, c, { now: new Date(), includePrivate: true })) };
  });

  route('GET', /^\/api\/admin\/requests$/, async (ctx) => {
    requireUser(ctx, ['admin']);
    const rows = db.prepare('SELECT * FROM requests ORDER BY created_at DESC LIMIT 200').all();
    return { requests: rows.map((r) => requestSummary(r, { includeCustomer: true })) };
  });

  route('POST', /^\/api\/admin\/categories$/, async (ctx) => {
    const admin = requireUser(ctx, ['admin']);
    const body = ctx.body;
    const name = str(body.ar, { field: 'اسم القسم', max: 60 });
    const blurb = str(body.blurb, { field: 'الوصف', max: 160, required: false }) || '';
    const types = (Array.isArray(body.types) ? body.types : []).filter((t) => ['installation', 'maintenance'].includes(t));
    if (!types.length) throw bad('اختار نوع نشاط واحد على الأقل');
    const licenceNames = { cr: 'الرقم الموحد', baladi: 'رخصة البلدية', industrial: 'رخصة الأمن الصناعي', safety: 'رخصة السلامة' };
    const keys = (Array.isArray(body.requirementKeys) ? body.requirementKeys : []).filter((k) => licenceNames[k]);
    if (!keys.length) throw bad('اختار ترخيص واحد على الأقل');
    const extra = str(body.extraLicence, { field: 'ترخيص إضافي', max: 80, required: false });
    const requirements = {};
    for (const type of types) {
      requirements[type] = keys.map((k) => ({
        key: k,
        ar: k === 'industrial' ? 'رخصة الأمن الصناعي — ' + (type === 'maintenance' ? 'صيانة' : 'تركيب') : licenceNames[k],
      }));
      if (extra) requirements[type].push({ key: 'custom-' + crypto.randomBytes(3).toString('hex'), ar: extra });
    }
    const slug = name.replace(/\s+/g, '-').replace(/[^a-zA-Z0-9-]/g, '');
    const id = 'cat-' + (slug ? slug + '-' : '') + crypto.randomBytes(3).toString('hex');
    const sort = 100 + db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
    db.prepare('INSERT INTO categories (id, ar, blurb, types, requirements, builtin, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, name, blurb, JSON.stringify(types), JSON.stringify(requirements), 0, 1, sort, dbm.nowIso());
    dbm.audit(db, { actorId: admin.id, action: 'category_created', entity: 'category', entityId: id, detail: { name, types, keys } });
    return { category: dbm.getCategory(db, id) };
  });

  route('PATCH', /^\/api\/admin\/categories\/([^/]+)$/, async (ctx, m) => {
    const admin = requireUser(ctx, ['admin']);
    const category = dbm.getCategory(db, m[1]);
    if (!category) throw notFound('القسم مش موجود');
    if (ctx.body.active !== undefined) {
      db.prepare('UPDATE categories SET active = ? WHERE id = ?').run(ctx.body.active ? 1 : 0, category.id);
      dbm.audit(db, { actorId: admin.id, action: ctx.body.active ? 'category_enabled' : 'category_disabled', entity: 'category', entityId: category.id });
    }
    return { category: dbm.getCategory(db, category.id) };
  });

  /* the owner sets his own password once, through a one-time link from the server
     log. Nothing here is a shared secret and nothing is sent by email. */
  route('POST', /^\/api\/owner\/setup$/, async (ctx) => {
    rateLimit(ctx.req, 'owner_setup', 10, 3600_000);
    const token = str(ctx.body.token, { field: 'الرمز', max: 200 });
    const password = String(ctx.body.password || '');
    if (password.length < 10) throw bad('كلمة المرور لازم ١٠ أحرف على الأقل');
    const user = auth.consumeEmailToken(db, token, 'owner-setup');
    if (!user) throw bad('الرابط غير صحيح أو مستخدم قبل كده');
    db.prepare("UPDATE users SET pass_hash = ?, role = 'admin', email_verified = 1 WHERE id = ?")
      .run(auth.hashPassword(password), user.id);
    dbm.audit(db, { actorId: user.id, action: 'owner_password_set', entity: 'user', entityId: user.id });
    const session = auth.createSession(db, user.id);
    setSessionCookie(ctx.res, session);
    return { ok: true, user: auth.publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) };
  });

  route('GET', /^\/api\/admin\/audit$/, async (ctx) => {
    requireUser(ctx, ['admin']);
    const limit = Math.min(200, Number(ctx.query.get('limit')) || 50);
    return { entries: db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?').all(limit) };
  });

  /* ---------- static files ---------- */

  const LOGIN_ONLY_PAGES = new Set(['/companies.html', '/profile.html']);

  function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const filePath = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
    if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403).end('forbidden'); return; }
    fs.readFile(filePath, (err, data) => {
      if (err) {
        if (err.code === 'ENOENT') { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('مش موجود'); return; }
        res.writeHead(500).end('error');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': data.length,
        'Cache-Control': ext === '.html' || ext === '.js' ? 'no-store' : 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      });
      res.end(data);
    });
  }

  /* ---------- request handling ---------- */

  async function handle(req, res) {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    let pathname = url.pathname;
    try { pathname = decodeURIComponent(pathname); } catch (e) { /* keep the raw path */ }

    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end('method not allowed'); return; }
      /* دليل الشركات وملف الشركة للعملاء المسجّلين فقط */
      if (LOGIN_ONLY_PAGES.has(pathname) && !currentUser(req)) {
        const next = pathname + (url.search || '');
        res.writeHead(302, {
          Location: '/login.html?next=' + encodeURIComponent(next),
          'Cache-Control': 'no-store',
        }).end();
        return;
      }
      serveStatic(req, res, pathname);
      return;
    }

    const matched = routes.filter((r) => r.method === req.method && r.pattern.test(pathname));
    if (!matched.length) {
      json(res, 404, { error: { code: 'no_route', message: 'المسار غير موجود' } });
      return;
    }

    const ctx = {
      req, res, query: url.searchParams, body: {}, user: null,
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') checkOrigin(req);
      ctx.user = currentUser(req);
      if (req.method !== 'GET' && req.method !== 'HEAD') ctx.body = await readBody(req);
      if (trialLocked && req.method !== 'GET' && req.method !== 'HEAD' && !WRITE_EXEMPT.has(pathname)) {
        const isOwner = ctx.user && ctx.user.role === 'admin';
        const hasCode = trialCode && String(req.headers['x-trial-code'] || '') === trialCode;
        if (!isOwner && !hasCode) {
          throw new HttpError(403, 'trial_locked',
            'نسخة تجربة للعرض بس: التسجيل ورفع المستندات وإرسال الطلبات مقفولين عليها، وأي بيانات فيها بتترجع لاصلها مع كل تحديث. للدخول كمالك المنصة استخدم حسابك.');
        }
      }
      const routeDef = matched[0];
      const m = pathname.match(routeDef.pattern);
      const payload = await routeDef.handler(ctx, m);
      json(res, 200, payload);
    } catch (err) {
      if (err instanceof HttpError) {
        json(res, err.status, { error: { code: err.code, message: err.message, ...err.extra } });
        return;
      }
      log.error('API error', req.method, pathname, err);
      json(res, 500, { error: { code: 'server', message: 'خطأ في السيرفر' } });
    }
  }

  return http.createServer((req, res) => { handle(req, res); });
}

/* ---------- boot helpers ---------- */

/* One owner account with a password only the owner holds (the trial build keeps
   no shared demo password). */
function ensureOwner(db, email, password) {
  const mail = String(email).trim().toLowerCase();
  const hash = auth.hashPassword(password);
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(mail);
  if (existing) {
    db.prepare("UPDATE users SET pass_hash = ?, role = 'admin', email_verified = 1 WHERE id = ?").run(hash, existing.id);
    dbm.audit(db, { actorId: existing.id, action: 'owner_password_set', entity: 'user', entityId: existing.id });
    return { created: false, id: existing.id };
  }
  const id = dbm.uid('usr');
  db.prepare('INSERT INTO users (id, email, pass_hash, role, name, phone, email_verified, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, mail, hash, 'admin', 'مالك المنصة', null, 1, dbm.nowIso());
  dbm.audit(db, { actorId: id, action: 'owner_created', entity: 'user', entityId: id });
  return { created: true, id };
}

/* An owner account with an unusable password until the one-time setup link is used. */
function ensureOwnerShell(db, email) {
  const mail = String(email).trim().toLowerCase();
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(mail);
  if (existing) {
    db.prepare("UPDATE users SET role = 'admin', email_verified = 1 WHERE id = ?").run(existing.id);
    return existing;
  }
  const id = dbm.uid('usr');
  const unusable = auth.hashPassword(require('node:crypto').randomBytes(32).toString('hex'));
  db.prepare('INSERT INTO users (id, email, pass_hash, role, name, phone, email_verified, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, mail, unusable, 'admin', 'مالك المنصة', null, 1, dbm.nowIso());
  return { id, email: mail };
}

/* The seeded demo accounts keep their data (companies, licences, requests) but
   nobody can sign in with the published demo password any more. */
function lockDemoLogins(db) {
  const scramble = auth.hashPassword(require('node:crypto').randomBytes(32).toString('hex'));
  const rows = db.prepare("SELECT id FROM users WHERE email LIKE '%@jowda.test'").all();
  const stmt = db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?');
  rows.forEach((row) => stmt.run(scramble, row.id));
  dbm.audit(db, { action: 'demo_logins_locked', entity: 'users', detail: { count: rows.length } });
  return rows.length;
}

/* ---------- boot ---------- */

function boot({ dbPath, port, host, dev, trial, hosted, ownerEmail, ownerPassword, lockDemo, log = console }) {
  const db = dbm.open(dbPath);
  const seeded = seed(db);
  if (ownerEmail && ownerPassword) {
    const result = ensureOwner(db, ownerEmail, ownerPassword);
    log.log(`owner account ${result.created ? 'created' : 'updated'}: ${ownerEmail}`);
  }
  if (hosted && !(ownerEmail && ownerPassword)) {
    /* a hosted build never keeps a shared demo password: the seeded logins stop
       working and one owner account gets a one-time setup link in this log. */
    const locked = lockDemoLogins(db);
    log.log(`demo logins locked: ${locked}`);
    const owner = ensureOwnerShell(db, ownerEmail || 'hosnyzeiadadl@gmail.com');
    /* only until the owner has set a password once — after that a restart must not
       hand out a fresh reset link on every boot */
    const alreadySet = db.prepare("SELECT COUNT(*) AS n FROM email_tokens WHERE purpose = 'owner-setup' AND used_at IS NOT NULL").get().n;
    if (!alreadySet) {
      const token = auth.issueEmailToken(db, owner.id, 'owner-setup');
      log.log(`OWNER SETUP LINK: /owner-setup.html?token=${token}`);
    }
  }
  if (lockDemo) {
    const locked = lockDemoLogins(db);
    log.log(`demo logins locked: ${locked}`);
  }
  const server = createApp({ db, dev, trial, hosted, log });
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const addr = server.address();
      log.log(`JOWDA v4 running on http://${host}:${addr.port}  (db: ${dbPath}${seeded ? ', seeded' : ''})`);
      if (seeded) log.log(`seeded accounts — password: ${DEMO_PASSWORD}  (admin@jowda.test, customer@jowda.test, c1..c12@jowda.test)`);
      resolve({ server, db });
    });
  });
}

module.exports = { createApp, boot, DISTRICTS };

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '127.0.0.1';
  const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'jowda.db');
  const hosted = !!(process.env.RENDER || process.env.JOWDA_HOSTED === '1');
  const dev = process.env.JOWDA_DEV === '1' && !hosted;   /* dev mode is local-only */
  const trial = process.env.JOWDA_TRIAL === '1' || hosted;
  boot({
    dbPath, port, host, dev, trial, hosted,
    ownerEmail: process.env.JOWDA_OWNER_EMAIL || null,
    ownerPassword: process.env.JOWDA_OWNER_PASSWORD || null,
    lockDemo: process.env.JOWDA_LOCK_DEMO === '1',
  }).catch((err) => { console.error(err); process.exit(1); });
}
