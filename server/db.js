'use strict';
/* JOWDA — database access, identity helpers and the compliance rules.
 *
 * The compliance rules live here and only here. The browser renders what the
 * API returns, so the badge a customer sees and the rule that decides who
 * receives a request can never drift apart.
 */
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DAY = 86400000;

const uid = (prefix) => (prefix ? prefix + '_' : '') + crypto.randomUUID();
const nowIso = () => new Date().toISOString();

function open(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  return db;
}

function parseJson(value, fallback) {
  try { return JSON.parse(value); } catch (e) { return fallback; }
}

/* ---------- categories ---------- */

function categoryToApi(row) {
  if (!row) return null;
  return {
    id: row.id,
    ar: row.ar,
    blurb: row.blurb || '',
    types: parseJson(row.types, ['installation']),
    requirements: parseJson(row.requirements, {}),
    builtin: !!row.builtin,
    active: !!row.active,
  };
}

function listCategories(db, { includeInactive = false } = {}) {
  const rows = db.prepare(
    `SELECT * FROM categories ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort, ar`
  ).all();
  return rows.map(categoryToApi);
}

function getCategory(db, id) {
  return categoryToApi(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
}

function requirementsFor(category, activity) {
  const set = (category && category.requirements) || {};
  return set[activity] || set.installation || set.maintenance || [];
}

/* ---------- licence status ---------- */

function evalExpiry(iso, now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!iso) return { code: 'unreadable', ar: 'لا يوجد تاريخ انتهاء', tone: 'unknown', days: null };
  const end = new Date(iso + 'T23:59:59');
  if (isNaN(end)) return { code: 'unreadable', ar: 'تاريخ غير مقروء', tone: 'unknown', days: null };
  const days = Math.round((end - today) / DAY);
  if (days < 0) return { code: 'expired', ar: 'منتهية', tone: 'bad', days };
  if (days <= 30) return { code: 'expiring', ar: 'تنتهي قريبًا', tone: 'warn', days };
  return { code: 'valid', ar: 'سارية', tone: 'ok', days };
}

/* A licence counts only after the admin approves it (Hosny's rule, Dec 20).
 * Until then it is "بانتظار الاعتماد" and the company stays ineligible. */
function licenceStatus(lic, now) {
  now = now || new Date();
  if (!lic) return { code: 'missing', ar: 'غير مرفوعة', tone: 'bad', days: null };
  if (lic.review === 'pending') return { code: 'pending', ar: 'بانتظار الاعتماد', tone: 'warn', days: null };
  if (lic.review === 'rejected') return { code: 'rejected', ar: 'مرفوضة', tone: 'bad', days: null };
  const flags = parseJson(lic.flags, {});
  if (flags.hijri) return { code: 'hijri', ar: 'تاريخ هجري — تأكيد يدوي', tone: 'unknown', days: null };
  if (flags.registry) return { code: 'registry', ar: 'يحتاج استعلام من السجل الرسمي', tone: 'unknown', days: null };
  return evalExpiry(lic.expires, now);
}

const ELIGIBLE_CODES = new Set(['valid', 'expiring']);

/* ---------- compliance ---------- */

function companyLicences(db, companyId) {
  return db.prepare('SELECT * FROM licences WHERE company_id = ? ORDER BY submitted_at').all(companyId);
}

function compliance(company, category, activity, licences, now) {
  const reqs = requirementsFor(category, activity);
  const rows = reqs.map((req) => {
    const lic = (licences || []).find((l) => l.kind === req.key) || null;
    return { req, lic, status: licenceStatus(lic, now) };
  });
  const ok = rows.length > 0 && rows.every((r) => ELIGIBLE_CODES.has(r.status.code));
  return {
    activity,
    rows,
    eligible: ok,
    expired: rows.some((r) => r.status.code === 'expired'),
    pending: rows.filter((r) => r.status.code === 'pending').length,
    missing: rows.filter((r) => !r.lic).length,
  };
}

/* the soonest expiry among the licences this company's activity actually needs,
   so every surface can print the remaining time next to the badge */
function nearestExpiry(category, types, licences, now) {
  const wanted = new Set();
  const list = Array.isArray(types) ? types : parseJson(types, []);
  const acts = list.includes('installation') || !list.includes('maintenance') ? ['installation'] : ['maintenance'];
  (list.length ? list : acts).forEach((a) => ((category && category.requirements && category.requirements[a]) || []).forEach((r) => wanted.add(r.key)));
  let best = null;
  for (const lic of licences) {
    if (!wanted.has(lic.kind)) continue;
    const st = licenceStatus(lic, now);
    if (st.days == null) continue;
    if (!best || st.days < best.days) best = { label: lic.label || lic.kind, expires: lic.expires, days: st.days, code: st.code };
  }
  return best;
}

function overallBadge(company, category, licences, now) {
  const types = company.types || [];
  const nearest = nearestExpiry(category, types, licences, now);
  const inst = compliance(company, category, 'installation', licences, now);
  const maint = compliance(company, category, 'maintenance', licences, now);
  const used = types.includes('installation') || !types.includes('maintenance') ? inst : maint;
  const other = used === inst ? maint : inst;
  const best = used.eligible ? used : other.eligible ? other : null;
  if (best) {
    return { code: 'ok', ar: 'مرخّصة', tone: 'ok', detail: 'كل التراخيص المطلوبة سارية', nearest,
             installation: inst.eligible, maintenance: maint.eligible };
  }
  if (used.expired || other.expired) {
    return { code: 'expired', ar: 'ترخيص منتهي', tone: 'bad', detail: 'يوجد ترخيص منتهي — لا تُعرض عليها الطلبات', nearest,
             installation: inst.eligible, maintenance: maint.eligible };
  }
  if (used.pending || other.pending) {
    return { code: 'pending', ar: 'بانتظار الاعتماد', tone: 'warn', detail: 'فيه مستندات مستنية اعتماد الإدارة — مفيش طلبات لحد ما تُعتمد', nearest,
             installation: inst.eligible, maintenance: maint.eligible };
  }
  return { code: 'incomplete', ar: 'تراخيص ناقصة', tone: 'bad', detail: 'لا تستوفي شروط النشاط', nearest,
           installation: inst.eligible, maintenance: maint.eligible };
}

/* ---------- serialisers ---------- */

function licenceToApi(lic, now, { includePrivate = false } = {}) {
  const st = licenceStatus(lic, now);
  const out = {
    id: lic.id,
    kind: lic.kind,
    label: lic.label || lic.kind,
    no: lic.no,
    issuer: lic.issuer,
    issued: lic.issued,
    expires: lic.expires,
    source: lic.source,
    review: lic.review,
    status: st,
    submittedAt: lic.submitted_at,
    reviewedAt: lic.reviewed_at,
  };
  if (includePrivate) {
    out.flags = parseJson(lic.flags, {});
    out.payload = lic.payload || null;
    out.docThumb = lic.doc_thumb || null;
    out.reviewNote = lic.review_note || null;
  }
  return out;
}

/* real customer ratings; the seeded `rating` stays as demo history only */
function companyRatings(db, companyId) {
  const row = db.prepare('SELECT COUNT(*) AS n, AVG(stars) AS a FROM ratings WHERE company_id = ?').get(companyId) || {};
  return { count: row.n || 0, avg: row.a == null ? null : Math.round(row.a * 10) / 10 };
}

function companyReviews(db, companyId, limit = 20) {
  return db.prepare(
    `SELECT r.stars, r.note, r.created_at, r.updated_at, u.name AS customer, q.ref AS request_ref
       FROM ratings r JOIN users u ON u.id = r.user_id
       LEFT JOIN (SELECT id, ref FROM requests) q ON q.id = r.request_id
      WHERE r.company_id = ? ORDER BY r.updated_at DESC LIMIT ?`
  ).all(companyId, limit).map((r) => ({
    stars: r.stars, note: r.note || '', customer: r.customer || 'عميل', requestRef: r.request_ref,
    at: r.updated_at || r.created_at,
  }));
}

function companyToApi(db, company, { now = new Date(), includePrivate = false } = {}) {
  const category = getCategory(db, company.category_id);
  const licences = companyLicences(db, company.id);
  const badge = overallBadge({ ...company, types: parseJson(company.types, []) }, category, licences, now);
  const types = parseJson(company.types, []);
  const type = types.includes('installation') ? 'installation' : 'maintenance';
  const ratingSummary = companyRatings(db, company.id);
  const comp = compliance(company, category, type, licences, now);
  const out = {
    id: company.id,
    name: company.name,
    category: company.category_id,
    categoryName: category ? category.ar : company.category_id,
    cr: company.cr,
    vat: company.vat || null,
    shortAddress: company.short_address || null,
    district: company.district,
    types,
    x: company.x,
    y: company.y,
    jobs: company.jobs,
    rating: company.rating,
    ratingAvg: ratingSummary.count ? ratingSummary.avg : null,
    ratingCount: ratingSummary.count,
    badge,
    compliance: {
      activity: type,
      rows: comp.rows.map((r) => ({
        key: r.req.key,
        ar: r.req.ar,
        status: r.status,
        licence: r.lic ? { no: r.lic.no, issuer: r.lic.issuer, expires: r.lic.expires } : null,
      })),
    },
    licenceCount: licences.length,
    eligible: badge.code === 'ok',
    eligibility: { installation: badge.installation, maintenance: badge.maintenance },
  };
  /* public: which licences the company has on file and their state. The payload,
     the document photo and the reviewer's note stay private. */
  out.licences = licences.map((l) => licenceToApi(l, now, { includePrivate }));
  out.complianceByActivity = {};
  for (const activity of ['installation', 'maintenance']) {
    const c = compliance(company, category, activity, licences, now);
    out.complianceByActivity[activity] = {
      eligible: c.eligible,
      rows: c.rows.map((r) => ({
        key: r.req.key,
        ar: r.req.ar,
        status: r.status,
        licence: r.lic ? { no: r.lic.no, issuer: r.lic.issuer, expires: r.lic.expires } : null,
      })),
    };
  }
  return out;
}

/* ---------- ids ---------- */

function nextRequestRef(db) {
  const row = db.prepare("SELECT ref FROM requests ORDER BY ref DESC LIMIT 1").get();
  const last = row ? parseInt(String(row.ref).replace(/\D/g, ''), 10) : 1040;
  return 'R-' + ((Number.isFinite(last) ? last : 1040) + 1);
}

/* ---------- audit ---------- */

function audit(db, { actorId = null, action, entity = null, entityId = null, detail = null }) {
  db.prepare('INSERT INTO audit (at, actor_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)')
    .run(nowIso(), actorId, action, entity, entityId, detail ? JSON.stringify(detail) : null);
}

module.exports = {
  DAY, uid, nowIso, open, parseJson,
  categoryToApi, listCategories, getCategory, requirementsFor,
  evalExpiry, licenceStatus, companyLicences, compliance, overallBadge,
  licenceToApi, companyToApi, companyRatings, companyReviews, nextRequestRef, audit,
};
