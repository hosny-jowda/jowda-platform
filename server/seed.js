'use strict';
/* JOWDA — seed data.
 *
 * This is the Dec 20 demo state (12 companies across the four sections, the
 * same licences and the same pending approvals) loaded into the real database,
 * so the working build looks and behaves like the version Hosny reviewed.
 * Every seeded account is a local test account: password Demo!2026.
 */
const { uid, nowIso, compliance, getCategory, listCategories } = require('./db');
const { hashPassword } = require('./auth');

const DEMO_PASSWORD = 'Demo!2026';

function standardSet() {
  return {
    installation: [
      { key: 'cr', ar: 'الرقم الموحد' },
      { key: 'baladi', ar: 'رخصة البلدية' },
      { key: 'industrial', ar: 'رخصة الأمن الصناعي — تركيب' },
      { key: 'safety', ar: 'رخصة السلامة' },
    ],
    maintenance: [
      { key: 'cr', ar: 'الرقم الموحد' },
      { key: 'baladi', ar: 'رخصة البلدية' },
      { key: 'industrial', ar: 'رخصة الأمن الصناعي — صيانة' },
      { key: 'safety', ar: 'رخصة السلامة' },
    ],
  };
}

const CATEGORIES = [
  { id: 'elevators', ar: 'مصاعد', blurb: 'تركيب وصيانة المصاعد', sort: 10 },
  { id: 'ac', ar: 'مكيفات', blurb: 'تركيب وصيانة التكييف', sort: 20 },
  { id: 'kitchens', ar: 'مطابخ', blurb: 'تصميم وتركيب المطابخ', sort: 30 },
  { id: 'doors', ar: 'أبواب', blurb: 'تركيب وصيانة الأبواب', sort: 40 },
];

const LIC = {
  cr: 'الرقم الموحد',
  baladi: 'رخصة البلدية',
  industrial: 'رخصة الأمن الصناعي',
  safety: 'رخصة السلامة',
};

const COMPANIES = [
  {
    id: 'c1', name: 'مصاعد الأفق', category: 'elevators', cr: '7010456789', district: 'العليا',
    types: ['installation', 'maintenance'], jobs: 48, rating: 4.8, x: 46, y: 38,
    licences: [
      { kind: 'cr', no: '1010456789', issuer: 'وزارة التجارة', issued: '2023-02-11', expires: '2027-02-10', review: 'approved' },
      { kind: 'baladi', no: 'BL-4412-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-04-02', expires: '2027-04-01', review: 'approved' },
      { kind: 'industrial', no: 'IND-99214', issuer: 'وزارة الداخلية', issued: '2025-06-15', expires: '2027-06-14', review: 'approved' },
      { kind: 'safety', no: 'CD-77120', issuer: 'الدفاع المدني', issued: '2025-09-01', expires: '2027-08-31', review: 'approved' },
    ],
  },
  {
    id: 'c2', name: 'المصعد السعودي', category: 'elevators', cr: '7010778899', district: 'الملقا',
    types: ['installation'], jobs: 31, rating: 4.6, x: 30, y: 22,
    licences: [
      { kind: 'cr', no: '1010778899', issuer: 'وزارة التجارة', issued: '2022-08-20', expires: '2028-08-19', review: 'approved' },
      { kind: 'baladi', no: 'BL-2288-2026', issuer: 'وزارة الشؤون البلدية', issued: '2026-01-05', expires: '2027-01-04', review: 'approved' },
      { kind: 'industrial', no: 'IND-55120', issuer: 'وزارة الداخلية', issued: '2024-11-11', expires: '2026-11-10', review: 'approved' },
      { kind: 'safety', no: 'CD-22110', issuer: 'الدفاع المدني', issued: '2026-12-14', expires: '2027-05-01', review: 'pending' },
    ],
  },
  {
    id: 'c3', name: 'شركة الرفع الحديث', category: 'elevators', cr: '7010332211', district: 'حطين',
    types: ['maintenance'], jobs: 22, rating: 4.4, x: 24, y: 52,
    licences: [
      { kind: 'cr', no: '1010332211', issuer: 'وزارة التجارة', issued: '2021-05-30', expires: '2027-05-29', review: 'approved' },
      { kind: 'baladi', no: 'BL-8890-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-10-12', expires: '2027-10-11', review: 'approved' },
      { kind: 'industrial', no: 'IND-31007', issuer: 'وزارة الداخلية', issued: '2025-02-18', expires: '2027-02-17', review: 'approved' },
      { kind: 'safety', no: 'CD-40211', issuer: 'الدفاع المدني', issued: '2025-03-09', expires: '2027-03-08', review: 'approved' },
    ],
  },
  {
    id: 'c4', name: 'مصاعد النخبة', category: 'elevators', cr: '7010990011', district: 'الياسمين',
    types: ['installation', 'maintenance'], jobs: 12, rating: 4.1, x: 62, y: 18,
    licences: [
      { kind: 'cr', no: '1010990011', issuer: 'وزارة التجارة', issued: '2024-03-03', expires: '2027-03-02', review: 'approved' },
      { kind: 'baladi', no: 'BL-1102-2024', issuer: 'وزارة الشؤون البلدية', issued: '2024-07-19', expires: '2026-07-18', review: 'approved' },
    ],
  },
  {
    id: 'c5', name: 'الخليج للمصاعد', category: 'elevators', cr: '7010223344', district: 'النخيل',
    types: ['maintenance'], jobs: 9, rating: 4.0, x: 52, y: 68,
    licences: [
      { kind: 'cr', no: '1010223344', issuer: 'وزارة التجارة', issued: '2020-09-14', expires: '2027-09-13', review: 'approved' },
      { kind: 'baladi', no: 'BL-3341-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-12-01', expires: '2027-11-30', review: 'approved' },
      { kind: 'industrial', no: 'IND-11884', issuer: 'وزارة الداخلية', issued: '2025-01-22', expires: '2027-01-21', review: 'approved' },
      { kind: 'safety', no: 'CD-90551', issuer: 'الدفاع المدني', issued: '2024-12-30', expires: '2026-12-29', review: 'approved' },
    ],
  },
  {
    id: 'c6', name: 'شركة الدرج الذهبي', category: 'elevators', cr: '7010887755', district: 'الملقا',
    types: ['installation', 'maintenance'], jobs: 7, rating: 4.3, x: 38, y: 74,
    licences: [
      { kind: 'cr', no: '1010887755', issuer: 'وزارة التجارة', issued: '2024-05-02', expires: '2028-05-01', review: 'approved' },
      { kind: 'baladi', no: 'BL-7712-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-09-30', expires: '2027-09-29', review: 'approved' },
      { kind: 'industrial', no: 'IND-77120', issuer: 'وزارة الداخلية', issued: '2025-12-31', expires: '2027-12-30', review: 'approved' },
      { kind: 'safety', no: 'CD-44120', issuer: 'الدفاع المدني', issued: '2026-07-15', expires: '2027-07-14', review: 'pending' },
    ],
  },
  {
    id: 'c7', name: 'تبريد الرياض', category: 'ac', cr: '7010445566', district: 'الملقا',
    types: ['installation', 'maintenance'], jobs: 34, rating: 4.7, x: 70, y: 42,
    licences: [
      { kind: 'cr', no: '1010445566', issuer: 'وزارة التجارة', issued: '2023-06-04', expires: '2027-06-03', review: 'approved' },
      { kind: 'baladi', no: 'BL-5521-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-03-11', expires: '2027-03-10', review: 'approved' },
      { kind: 'industrial', no: 'IND-44120', issuer: 'وزارة الداخلية', issued: '2025-08-19', expires: '2027-08-18', review: 'approved' },
      { kind: 'safety', no: 'CD-33210', issuer: 'الدفاع المدني', issued: '2025-11-02', expires: '2027-11-01', review: 'approved' },
    ],
  },
  {
    id: 'c8', name: 'النسيم للتكييف', category: 'ac', cr: '7010556677', district: 'الياسمين',
    types: ['installation'], jobs: 11, rating: 4.2, x: 84, y: 28,
    licences: [
      { kind: 'cr', no: '1010556677', issuer: 'وزارة التجارة', issued: '2024-01-22', expires: '2028-01-21', review: 'approved' },
      { kind: 'baladi', no: 'BL-6644-2026', issuer: 'وزارة الشؤون البلدية', issued: '2026-02-09', expires: '2028-02-08', review: 'approved' },
      { kind: 'industrial', no: 'IND-66410', issuer: 'وزارة الداخلية', issued: '2025-05-30', expires: '2027-05-29', review: 'approved' },
      { kind: 'safety', no: 'CD-66330', issuer: 'الدفاع المدني', issued: '2026-12-01', expires: '2027-06-01', review: 'pending' },
    ],
  },
  {
    id: 'c9', name: 'مطابخ الأصالة', category: 'kitchens', cr: '7010667788', district: 'حطين',
    types: ['installation', 'maintenance'], jobs: 26, rating: 4.6, x: 18, y: 34,
    licences: [
      { kind: 'cr', no: '1010667788', issuer: 'وزارة التجارة', issued: '2022-11-14', expires: '2027-11-13', review: 'approved' },
      { kind: 'baladi', no: 'BL-7733-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-07-21', expires: '2027-07-20', review: 'approved' },
      { kind: 'industrial', no: 'IND-77330', issuer: 'وزارة الداخلية', issued: '2025-04-08', expires: '2027-04-07', review: 'approved' },
      { kind: 'safety', no: 'CD-77440', issuer: 'الدفاع المدني', issued: '2026-03-17', expires: '2028-03-16', review: 'approved' },
    ],
  },
  {
    id: 'c10', name: 'مطابخ النخبة الحديثة', category: 'kitchens', cr: '7010778891', district: 'الصحافة',
    types: ['installation'], jobs: 8, rating: 4.0, x: 14, y: 66,
    licences: [
      { kind: 'cr', no: '1010778891', issuer: 'وزارة التجارة', issued: '2025-02-02', expires: '2027-02-01', review: 'approved' },
      { kind: 'baladi', no: 'BL-8811-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-09-15', expires: '2027-09-14', review: 'approved' },
    ],
  },
  {
    id: 'c11', name: 'أبواب الحماية', category: 'doors', cr: '7010889900', district: 'النخيل',
    types: ['installation', 'maintenance'], jobs: 19, rating: 4.5, x: 58, y: 52,
    licences: [
      { kind: 'cr', no: '1010889900', issuer: 'وزارة التجارة', issued: '2023-09-27', expires: '2027-09-26', review: 'approved' },
      { kind: 'baladi', no: 'BL-9911-2025', issuer: 'وزارة الشؤون البلدية', issued: '2025-06-05', expires: '2027-06-04', review: 'approved' },
      { kind: 'industrial', no: 'IND-88220', issuer: 'وزارة الداخلية', issued: '2025-10-23', expires: '2027-10-22', review: 'approved' },
      { kind: 'safety', no: 'CD-88550', issuer: 'الدفاع المدني', issued: '2026-01-12', expires: '2028-01-11', review: 'approved' },
    ],
  },
  {
    id: 'c12', name: 'مصنع الباب الذهبي', category: 'doors', cr: '7010990012', district: 'العليا',
    types: ['maintenance'], jobs: 6, rating: 3.9, x: 72, y: 66,
    licences: [
      { kind: 'cr', no: '1010990012', issuer: 'وزارة التجارة', issued: '2021-04-19', expires: '2027-04-18', review: 'approved' },
      { kind: 'baladi', no: 'BL-1221-2024', issuer: 'وزارة الشؤون البلدية', issued: '2024-10-01', expires: '2026-10-01', review: 'approved' },
      { kind: 'industrial', no: 'IND-99110', issuer: 'وزارة الداخلية', issued: '2025-03-03', expires: '2027-03-02', review: 'approved' },
      { kind: 'safety', no: 'CD-99660', issuer: 'الدفاع المدني', issued: '2025-12-20', expires: '2027-12-19', review: 'approved' },
    ],
  },
];

const REQUESTS = [
  { ref: 'R-1041', category: 'elevators', activity: 'installation', title: 'تركيب مصعد ٦ أدوار', district: 'العليا', audience: 'all', onMap: 1, quotes: [['c1', 185000, 'شامل التركيب والتشغيل وضمان سنتين']] },
  { ref: 'R-1040', category: 'ac', activity: 'installation', title: 'تركيب مكيف سبليت ٢٤ وحدة', district: 'الياسمين', audience: 'all', onMap: 1, quotes: [['c7', 3400, 'الوحدة والتركيب، ضمان سنة']] },
  { ref: 'R-1039', category: 'elevators', activity: 'maintenance', title: 'صيانة مصعد شهرية', district: 'الملقا', audience: 'all', onMap: 1, quotes: [['c3', 1200, 'زيارة شهرية + طوارئ'], ['c5', 950, 'زيارة شهرية']] },
];

function seed(db) {
  const existing = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (existing.n > 0) return false;

  const pass = hashPassword(DEMO_PASSWORD);
  const at = nowIso();
  const insertUser = db.prepare(
    'INSERT INTO users (id, email, pass_hash, role, name, phone, email_verified, created_at) VALUES (?,?,?,?,?,?,?,?)'
  );
  const insertCategory = db.prepare(
    'INSERT INTO categories (id, ar, blurb, types, requirements, builtin, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
  );
  const insertCompany = db.prepare(
    'INSERT INTO companies (id, user_id, name, category_id, cr, vat, short_address, district, types, x, y, jobs, rating, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  );
  const insertLicence = db.prepare(
    `INSERT INTO licences (id, company_id, kind, label, no, issuer, issued, expires, source, payload, flags, doc_thumb, review, review_note, submitted_by, submitted_at, reviewed_by, reviewed_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );

  const adminId = uid('usr');
  insertUser.run(adminId, 'admin@jowda.test', pass, 'admin', 'إدارة جودة', null, 1, at);
  const customerId = uid('usr');
  insertUser.run(customerId, 'customer@jowda.test', pass, 'customer', 'عميل تجريبي', '0555000111', 1, at);

  for (const c of CATEGORIES) {
    insertCategory.run(c.id, c.ar, c.blurb, JSON.stringify(['installation', 'maintenance']),
      JSON.stringify(standardSet()), 1, 1, c.sort, at);
  }

  for (const co of COMPANIES) {
    const userId = uid('usr');
    insertUser.run(userId, co.id + '@jowda.test', pass, 'company', co.name, '0555000' + co.id.replace('c', '') + '0', 1, at);
    const n = Number(co.id.replace('c', ''));
    const vat = '3' + String(10122393500000 + n * 7).slice(0, 13) + '3';
    const short = ['RRRD', 'JEDD', 'DMAM', 'MAKK'][n % 4] + String(2900 + n * 11);
    insertCompany.run(co.id, userId, co.name, co.category, co.cr, vat, short, co.district, JSON.stringify(co.types), co.x, co.y, co.jobs, co.rating, at);
    for (const l of co.licences) {
      insertLicence.run(uid('lic'), co.id, l.kind, LIC[l.kind] || l.kind, l.no, l.issuer, l.issued, l.expires,
        'qr', null, '{}', null, l.review, null,
        l.review === 'pending' ? userId : adminId, at,
        l.review === 'approved' ? adminId : null, l.review === 'approved' ? at : null);
    }
  }

  /* requests + deliveries, computed with the same rules the API uses */
  const insertRequest = db.prepare(
    'INSERT INTO requests (id, ref, user_id, category_id, activity, title, details, district, audience, on_map, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
  );
  const insertTarget = db.prepare('INSERT INTO request_targets (request_id, company_id, reason, delivered_at) VALUES (?,?,?,?)');
  const insertQuote = db.prepare('INSERT INTO quotes (id, request_id, company_id, amount, note, status, created_at) VALUES (?,?,?,?,?,?,?)');

  for (const r of REQUESTS) {
    const id = uid('req');
    const category = getCategory(db, r.category);
    insertRequest.run(id, r.ref, customerId, r.category, r.activity, r.title, null, r.district, r.audience, r.onMap, 'open', at);
    const companies = db.prepare('SELECT * FROM companies WHERE category_id = ?').all(r.category);
    for (const co of companies) {
      const types = JSON.parse(co.types);
      if (!types.includes(r.activity)) continue;
      const comp = compliance(co, category, r.activity, db.prepare('SELECT * FROM licences WHERE company_id = ?').all(co.id), new Date());
      if (!comp.eligible) continue;
      insertTarget.run(id, co.id, 'broadcast', at);
    }
    for (const [companyId, amount, note] of r.quotes) {
      insertQuote.run(uid('qte'), id, companyId, amount, note, 'sent', at);
    }
  }

  return true;
}

module.exports = { seed, DEMO_PASSWORD, CATEGORIES, COMPANIES };
