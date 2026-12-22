'use strict';
/* JOWDA — end-to-end test over the real HTTP API.
 *
 *   npm test        (node test/e2e.js)
 *
 * Boots the server on a random port with a throwaway database, then walks the
 * flows a real user goes through: signup → verify → request → delivery →
 * company quote → admin approval → eligibility change → map privacy.
 * No mocks: every assertion is a real HTTP call against a real SQLite file.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { boot } = require('../server/index.js');

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('  ✓ ' + name);
  } else {
    failed += 1;
    failures.push(name + (detail ? ' — ' + JSON.stringify(detail) : ''));
    console.log('  ✗ ' + name + (detail ? '  → ' + JSON.stringify(detail) : ''));
  }
}

function section(title) { console.log('\n' + title); }

/* one cookie jar per "browser" */
function client(base) {
  let cookie = null;
  async function call(method, url, body) {
    const res = await fetch(base + url, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
  }
  return {
    get: (u) => call('GET', u),
    post: (u, b) => call('POST', u, b === undefined ? {} : b),
    patch: (u, b) => call('PATCH', u, b),
    reset: () => { cookie = null; },
  };
}

(async () => {
  const dbPath = path.join(os.tmpdir(), 'jowda-e2e-' + Date.now() + '.db');
  const { server, db } = await boot({ dbPath, port: 0, host: '127.0.0.1', dev: true, log: { log() {}, error: console.error } });
  const base = 'http://127.0.0.1:' + server.address().port;
  const anon = client(base);
  const customer = client(base);
  const customer2 = client(base);
  const c1 = client(base);
  const c2 = client(base);
  const c4 = client(base);
  const c6 = client(base);
  const admin = client(base);

  try {
    section('seed + public data');
    const health = await anon.get('/api/health');
    check('health responds', health.status === 200 && health.data.ok === true);
    const cats = await anon.get('/api/categories');
    check('four built-in sections, equal', cats.data.categories.length === 4 &&
      ['مصاعد', 'مكيفات', 'مطابخ', 'أبواب'].every((n) => cats.data.categories.some((c) => c.ar === n)),
      cats.data.categories.map((c) => c.ar));
    const comps = await anon.get('/api/companies');
    check('12 seeded companies on the map', comps.data.total === 12, comps.data.total);
    const c1row = comps.data.companies.find((c) => c.id === 'c1');
    const c2row = comps.data.companies.find((c) => c.id === 'c2');
    const c4row = comps.data.companies.find((c) => c.id === 'c4');
    const c10row = comps.data.companies.find((c) => c.id === 'c10');
    check('c1 is eligible', c1row.badge.code === 'ok');
    check('c2 blocked by an expired licence', c2row.badge.code === 'expired', c2row.badge);
    check('c4 blocked by an expired municipal licence', c4row.badge.code === 'expired', c4row.badge);
    check('c10 blocked by missing licences', c10row.badge.code === 'incomplete', c10row.badge);
    const pub = await anon.get('/api/companies/c1');
    check('public profile hides the QR payload and document photo',
      pub.data.company.licences.every((l) => l.payload === undefined && l.docThumb === undefined));

    section('accounts');
    const badLogin = await anon.post('/api/auth/login', { email: 'customer@jowda.test', password: 'wrong-password' });
    check('wrong password is rejected', badLogin.status === 401);
    const login = await customer.post('/api/auth/login', { email: 'customer@jowda.test', password: 'Demo!2026' });
    check('customer can log in', login.status === 200 && login.data.user.role === 'customer', login.data);
    const me = await customer.get('/api/me');
    check('session cookie keeps the visitor logged in', me.data.user && me.data.user.email === 'customer@jowda.test');

    const signup = await customer2.post('/api/auth/signup', {
      role: 'customer', name: 'عميل جديد', email: 'new.customer@example.com', phone: '0551234567', password: 'strongpass1',
    });
    check('signup returns a session and a dev verification link', signup.status === 200 && !!signup.data.devVerifyLink, signup.data && signup.data.error);
    const blocked = await customer2.post('/api/requests', {
      categoryId: 'elevators', activity: 'installation', title: 'طلب قبل التأكيد', district: 'العليا', audience: 'all', onMap: true,
    });
    check('unverified account cannot publish a request', blocked.status === 403 && blocked.data.error.code === 'unverified', blocked.data);
    const outbox = await anon.get('/api/dev/outbox?to=new.customer@example.com');
    const link = outbox.data.messages[0].link;
    const token = link.split('token=')[1];
    const verified = await customer2.post('/api/auth/verify', { token });
    check('email verification token works once', verified.status === 200 && verified.data.user.emailVerified === true);
    const reuse = await customer2.post('/api/auth/verify', { token });
    check('a used verification token is refused', reuse.status === 400);

    section('request → delivery');
    const req = await customer2.post('/api/requests', {
      categoryId: 'elevators', activity: 'installation', title: 'تركيب مصعد ٨ أدوار', district: 'العليا', audience: 'all', onMap: true,
    });
    check('request created', req.status === 200, req.data && req.data.error);
    check('delivered only to eligible installation companies (c1)', req.data.delivered === 1 &&
      req.data.request.targets.length === 1 && req.data.request.targets[0].companyId === 'c1', req.data.request && req.data.request.targets);
    check('request got a public reference', /^R-\d+$/.test(req.data.request.ref), req.data.request.ref);
    const hidden = await customer2.post('/api/requests', {
      categoryId: 'elevators', activity: 'maintenance', title: 'صيانة سرية', district: 'حطين', audience: 'all', onMap: false,
    });
    check('privacy-off request created', hidden.status === 200 && hidden.data.request.onMap === false);
    const pins = await anon.get('/api/map/requests');
    const refs = pins.data.pins.map((p) => p.ref);
    check('visible request appears on the map', refs.includes(req.data.request.ref), refs);
    check('hidden request never appears on the map', !refs.includes(hidden.data.request.ref), refs);
    const pin = pins.data.pins.find((p) => p.ref === req.data.request.ref);
    check('public pin carries no title and no customer data',
      pin && pin.title === undefined && pin.customer === undefined && pin.categoryName === 'مصاعد', pin);

    const picked = await customer2.post('/api/requests', {
      categoryId: 'elevators', activity: 'installation', title: 'طلب لشركة محددة', district: 'العليا',
      audience: 'picked', companyIds: ['c4'], onMap: false,
    });
    check('picking an ineligible company is refused with the reason',
      picked.status === 400 && /مش مؤهّلة/.test(picked.data.error.message), picked.data && picked.data.error);

    section('company side');
    const c1login = await c1.post('/api/auth/login', { email: 'c1@jowda.test', password: 'Demo!2026' });
    check('company account logs in', c1login.status === 200 && c1login.data.company.id === 'c1');
    const inbox = await c1.get('/api/company/requests');
    const delivered = inbox.data.requests.find((r) => r.ref === req.data.request.ref);
    check('delivered request is in the company inbox', !!delivered, inbox.data.requests.map((r) => r.ref));
    check('delivered request shows the customer contact', delivered && delivered.customer && delivered.customer.phone === '0551234567', delivered && delivered.customer);
    const quote = await c1.post(`/api/company/requests/${delivered.id}/quote`, { amount: 210000, note: 'شامل التركيب' });
    check('company sends a quote', quote.status === 200 && quote.data.request.myQuote.amount === 210000);
    const customerView = await customer2.get('/api/requests/' + delivered.id);
    check('customer sees the quote with the company name',
      customerView.data.request.quotes.length === 1 &&
      customerView.data.request.quotes[0].companyName === 'مصاعد الأفق', customerView.data.request.quotes);
    const otherCustomer = await customer.get('/api/requests/' + delivered.id);
    check('another customer cannot read the request', otherCustomer.status === 403);

    const c4login = await c4.post('/api/auth/login', { email: 'c4@jowda.test', password: 'Demo!2026' });
    check('ineligible company logs in', c4login.status === 200 && c4login.data.company.badge.code === 'expired');
    const c4inbox = await c4.get('/api/company/requests');
    check('ineligible company received nothing', c4inbox.data.eligible === false && c4inbox.data.requests.length === 0);
    const steal = await c4.post(`/api/company/requests/${delivered.id}/quote`, { amount: 1000 });
    check('a company the request was not sent to cannot quote', steal.status === 403, steal.data);

    section('admin approvals change eligibility');
    const adminLogin = await admin.post('/api/auth/login', { email: 'admin@jowda.test', password: 'Demo!2026' });
    check('admin logs in', adminLogin.status === 200 && adminLogin.data.user.role === 'admin');
    const queue = await admin.get('/api/admin/licences?review=pending');
    check('queue holds the three seeded pending licences', queue.data.counts.pending === 3, queue.data.counts);
    check('queue item carries the document photo field', queue.data.items.every((i) => 'docThumb' in i));
    const c6safety = queue.data.items.find((i) => i.company && i.company.id === 'c6');
    check('c6 pending item found', !!c6safety, queue.data.items.map((i) => i.company && i.company.id));
    check('c6 shows as waiting for approval before the decision',
      comps.data.companies.find((c) => c.id === 'c6').badge.code === 'pending');
    const approve = await admin.post(`/api/admin/licences/${c6safety.id}/review`, { decision: 'approved', note: 'مطابق للأصل' });
    check('approving the last pending licence flips c6 to eligible', approve.status === 200 && approve.data.company.badge.code === 'ok', approve.data.company && approve.data.company.badge);
    const c6login = await c6.post('/api/auth/login', { email: 'c6@jowda.test', password: 'Demo!2026' });
    check('c6 now logs in eligible', c6login.data.company.badge.code === 'ok');
    const after = await customer2.post('/api/requests', {
      categoryId: 'elevators', activity: 'installation', title: 'طلب بعد الاعتماد', district: 'الملقا', audience: 'all', onMap: false,
    });
    const ids = after.data.request.targets.map((t) => t.companyId).sort();
    check('new request now reaches c1 and c6', after.data.delivered === 2 && ids.join(',') === 'c1,c6', ids);
    const c6inbox = await c6.get('/api/company/requests');
    check('c6 sees the new request in its inbox', c6inbox.data.requests.some((r) => r.ref === after.data.request.ref));

    const c8queue = await admin.get('/api/admin/licences?review=pending');
    const c8safety = c8queue.data.items.find((i) => i.company && i.company.id === 'c8');
    const reject = await admin.post(`/api/admin/licences/${c8safety.id}/review`, { decision: 'rejected', note: 'الصورة غير واضحة' });
    check('rejecting a licence keeps the company ineligible', reject.status === 200 && reject.data.company.badge.code !== 'ok', reject.data.company && reject.data.company.badge);
    const c8 = client(base);
    await c8.post('/api/auth/login', { email: 'c8@jowda.test', password: 'Demo!2026' });
    const resubmit = await c8.post('/api/company/licences', {
      kind: 'safety', no: 'CD-66330', issuer: 'الدفاع المدني', expires: '2028-01-01', source: 'qr', flags: {},
    });
    const back = resubmit.data.company.licences.find((l) => l.kind === 'safety');
    check('a rejected licence can be re-submitted and goes back to pending', back.review === 'pending', back);
    check('company still ineligible while pending', resubmit.data.company.badge.code !== 'ok');

    section('sections are data');
    const created = await admin.post('/api/admin/categories', {
      ar: 'ألمنيوم وزجاج', types: ['installation'], requirementKeys: ['cr', 'baladi'], extraLicence: 'رخصة الألمنيوم',
    });
    check('admin adds a section', created.status === 200 && created.data.category.id.startsWith('cat-'), created.data && created.data.error);
    const cats2 = await anon.get('/api/categories');
    check('new section shows up for every page', cats2.data.categories.some((c) => c.ar === 'ألمنيوم وزجاج'));
    const newCat = cats2.data.categories.find((c) => c.ar === 'ألمنيوم وزجاج');
    check('new section has the requirements the admin set',
      newCat.requirements.installation.length === 3 && newCat.requirements.installation.some((r) => r.ar === 'رخصة الألمنيوم'),
      newCat.requirements.installation);

    const alu = client(base);
    const aluSignup = await alu.post('/api/auth/signup', {
      role: 'company', name: 'مسؤول الألمنيوم', email: 'alu@example.com', phone: '0559999999', password: 'strongpass1',
      company: { name: 'ألمنيوم الرياض', categoryId: newCat.id, activityType: 'installation', district: 'العليا', cr: '7010111222' },
    });
    check('a company can register in the new section', aluSignup.status === 200 && aluSignup.data.company.category === newCat.id, aluSignup.data && aluSignup.data.error);
    const badVat = await client(base).post('/api/auth/signup', {
      role: 'company', name: 'تست', email: 'badvat@example.com', phone: '0559999998', password: 'strongpass1',
      company: { name: 'شركة رقم ضريبي غلط', categoryId: newCat.id, activityType: 'installation', district: 'العليا', cr: '7010111223', vat: '31012239350000' },
    });
    check('a VAT number that is not 15 digits ending in 3 is rejected', badVat.status === 400, badVat.data && badVat.data.error);
    const badShort = await client(base).post('/api/auth/signup', {
      role: 'company', name: 'تست', email: 'badshort@example.com', phone: '0559999997', password: 'strongpass1',
      company: { name: 'شركة عنوان غلط', categoryId: newCat.id, activityType: 'installation', district: 'العليا', cr: '7010111224', shortAddress: 'RRRD292' },
    });
    check('a short address that is not 4 letters + 4 digits is rejected', badShort.status === 400, badShort.data && badShort.data.error);
    const goodIds = await client(base).post('/api/auth/signup', {
      role: 'company', name: 'تست', email: 'goodids@example.com', phone: '0559999996', password: 'strongpass1',
      company: { name: 'شركة هوية سليمة', categoryId: newCat.id, activityType: 'installation', district: 'العليا', cr: '7010111225', vat: '310122393500003', shortAddress: 'rrrd2929' },
    });
    check('valid VAT + short address are accepted and stored', goodIds.status === 200 &&
      goodIds.data.company.vat === '310122393500003' && goodIds.data.company.shortAddress === 'RRRD2929',
      goodIds.data && goodIds.data.company && [goodIds.data.company.vat, goodIds.data.company.shortAddress]);

    const withDoc = await client(base).post('/api/auth/signup', {
      role: 'company', name: 'تست مستند', email: 'withdoc@example.com', phone: '0559999995', password: 'strongpass1',
      company: {
        name: 'شركة بمستند', categoryId: newCat.id, activityType: 'installation', district: 'العليا', cr: '7010111226',
        documents: [{ kind: 'baladi', no: 'BL-999', docThumb: 'data:image/jpeg;base64,' + 'A'.repeat(200) }],
      },
    });
    check('documents attached at signup are stored', withDoc.status === 200 &&
      (withDoc.data.company.licences || []).some((l) => l.kind === 'baladi' && l.review === 'pending'),
      withDoc.data && withDoc.data.company && withDoc.data.company.licences && withDoc.data.company.licences.length);

    const comps2 = await anon.get('/api/companies');
    check('a brand-new company with no licences stays off the public map',
      !comps2.data.companies.some((c) => c.name === 'ألمنيوم الرياض'));
    const aluToken = (await anon.get('/api/dev/outbox?to=alu@example.com')).data.messages[0].link.split('token=')[1];
    await alu.post('/api/auth/verify', { token: aluToken });
    const aluLic = await alu.post('/api/company/licences', {
      kind: 'cr', no: '1010111222', issuer: 'وزارة التجارة', expires: '2028-01-01', source: 'manual', flags: {},
    });
    check('company submits a licence for the new section', aluLic.status === 200 &&
      aluLic.data.company.licences.find((l) => l.kind === 'cr').review === 'pending', aluLic.data && aluLic.data.error);
    const aluQueue = await admin.get('/api/admin/licences?review=pending');
    const aluItem = aluQueue.data.items.find((i) => i.company && i.company.name === 'ألمنيوم الرياض' && i.kind === 'cr');
    check('the new section submission lands in the same approval queue', !!aluItem);

    const disable = await admin.patch('/api/admin/categories/' + newCat.id, { active: false });
    check('admin can switch a section off', disable.status === 200 && disable.data.category.active === false);
    const cats3 = await anon.get('/api/categories');
    check('a switched-off section disappears from the platform', !cats3.data.categories.some((c) => c.id === newCat.id));

    section('the customer picks a quote');
    const mine = await customer.get('/api/requests');
    const r1039 = mine.data.requests.find((r) => r.ref === 'R-1039');
    check('seeded request has two competing quotes', r1039 && r1039.quotes.length === 2, r1039 && r1039.quotes.length);
    const winner = r1039.quotes[0];
    const loser = r1039.quotes[1];
    const foreignAccept = await customer2.post(`/api/requests/${r1039.id}/quotes/${winner.id}/accept`, {});
    check('another customer cannot accept a quote on this request', foreignAccept.status === 403);
    const accept = await customer.post(`/api/requests/${r1039.id}/quotes/${winner.id}/accept`, {});
    check('accepting a quote succeeds', accept.status === 200, accept.data && accept.data.error);
    const afterAccept = accept.data.request;
    check('the accepted quote is marked accepted',
      afterAccept.quotes.find((q) => q.id === winner.id).status === 'accepted', afterAccept.quotes.map((q) => q.status));
    check('the other quote is declined',
      afterAccept.quotes.find((q) => q.id === loser.id).status === 'declined');
    check('the request closes when a quote is accepted', afterAccept.status === 'closed');
    const lateQuote = await c1.post(`/api/company/requests/${r1039.id}/quote`, { amount: 500 });
    check('no company can quote on a closed request', lateQuote.status === 400, lateQuote.data && lateQuote.data.error);
    const secondAccept = await customer.post(`/api/requests/${r1039.id}/quotes/${loser.id}/accept`, {});
    check('a closed request cannot be re-awarded', secondAccept.status === 400);

    section('customer rates the company');
    const companyId = winner.companyId || winner.company_id;
    const beforeRate = await anon.get(`/api/companies/${companyId}`);
    check('a company starts with no real ratings', beforeRate.data.company.ratingCount === 0, beforeRate.data.company.ratingCount);
    const foreignRate = await customer2.post('/api/ratings', { requestId: r1039.id, stars: 5 });
    check('another customer cannot rate this request', foreignRate.status === 403);
    const badStars = await customer.post('/api/ratings', { requestId: r1039.id, stars: 9 });
    check('stars outside 1..5 are rejected', badStars.status === 400);
    const rate = await customer.post('/api/ratings', { requestId: r1039.id, stars: 5, note: 'شغل نظيف' });
    check('the customer can rate the company that won the job', rate.status === 200, rate.data && rate.data.error);
    check('the rating lands on the company', rate.data.company.ratingCount === 1 && rate.data.company.ratingAvg === 5, rate.data.company.ratingAvg);
    check('the review text is kept', rate.data.reviews.length === 1 && rate.data.reviews[0].note === 'شغل نظيف');
    const rateAgain = await customer.post('/api/ratings', { requestId: r1039.id, stars: 3, note: 'اتأخر شوية' });
    check('re-rating edits the same rating', rateAgain.data.company.ratingCount === 1 && rateAgain.data.company.ratingAvg === 3, rateAgain.data.company.ratingAvg);
    const afterRate = await anon.get(`/api/companies/${companyId}`);
    check('the public company page carries the rating', afterRate.data.company.ratingAvg === 3 && afterRate.data.reviews.length === 1);

    section('hosted trial: no visitor can write');
    const trialDb = path.join(os.tmpdir(), 'jowda-trial-' + Date.now() + '.db');
    const trial = await boot({
      dbPath: trialDb, port: 0, host: '127.0.0.1', dev: false, trial: true, hosted: true,
      ownerEmail: 'owner@example.com', ownerPassword: 'OwnerPass!2026', lockDemo: true,
      log: { log() {}, error: console.error },
    });
    const tbase = 'http://127.0.0.1:' + trial.server.address().port;
    const tAnon = client(tbase);
    const tCustomer = client(tbase);
    const tCompany = client(tbase);
    const tAdmin = client(tbase);
    try {
      const browse = await tAnon.get('/api/companies');
      check('the trial stays browsable for visitors', browse.status === 200 && browse.data.total === 12);
      const trialSignup = await tAnon.post('/api/auth/signup', {
        role: 'company', name: 'دخيل', email: 'intruder@example.com', password: 'strongpass1',
        company: { name: 'شركة دخيلة', categoryId: 'elevators', activityType: 'installation', district: 'العليا', cr: '7010111777' },
      });
      check('a visitor cannot sign up on the trial', trialSignup.status === 403 && trialSignup.data.error.code === 'trial_locked', trialSignup.data && trialSignup.data.error);
      const trialCustomerSignup = await tAnon.post('/api/auth/signup', { role: 'customer', name: 'دخيل', email: 'intruder2@example.com', password: 'strongpass1' });
      check('a visitor cannot create a customer account on the trial', trialCustomerSignup.status === 403);
      const demoLogin = await tCustomer.post('/api/auth/login', { email: 'customer@jowda.test', password: 'Demo!2026' });
      check('seeded demo logins are locked on the trial', demoLogin.status === 401);
      const trialRequest = await tCustomer.post('/api/requests', {
        categoryId: 'elevators', activity: 'installation', title: 'طلب على التجربة', district: 'العليا', audience: 'all', onMap: true,
      });
      check('a signed-in non-owner cannot submit a request on the trial', trialRequest.status === 403, trialRequest.data && trialRequest.data.error);
      await tCompany.post('/api/auth/login', { email: 'owner@example.com', password: 'OwnerPass!2026' });
      const trialUpload = await tCompany.post('/api/company/licences', {
        kind: 'cr', no: 'X1', issuer: 'وزارة التجارة', source: 'manual',
        docThumb: 'data:image/jpeg;base64,' + 'A'.repeat(120),
      });
      check('a non-owner cannot upload documents on the trial', trialUpload.status === 403, trialUpload.data && trialUpload.data.error);
      const trialAdmin = await tAdmin.post('/api/auth/login', { email: 'owner@example.com', password: 'OwnerPass!2026' });
      check('the owner can still sign in on the trial', trialAdmin.status === 200 && trialAdmin.data.user.role === 'admin', trialAdmin.data && trialAdmin.data.error);
      const adminWrite = await tAdmin.post('/api/admin/categories', { ar: 'قسم تجربة', blurb: 'تجربة', types: ['installation'], requirementKeys: ['baladi'] });
      check('the owner can still manage the trial', adminWrite.status === 200, adminWrite.data && adminWrite.data.error);
    } finally {
      await new Promise((r) => trial.server.close(r));
      try { trial.db.close(); } catch (e) { /* ignore */ }
      ['', '-wal', '-shm'].forEach((suf) => { try { fs.unlinkSync(trialDb + suf); } catch (e) { /* ignore */ } });
    }

    section('guards and production mode');
    const customerOnCompany = await customer2.get('/api/company');
    check('a customer cannot open the company API', customerOnCompany.status === 403);
    const companyOnAdmin = await c1.get('/api/admin/summary');
    check('a company cannot read the admin summary', companyOnAdmin.status === 403);
    const anonOnRequests = await anon.get('/api/requests');
    check('an anonymous visitor cannot list requests', anonOnRequests.status === 401);

    const prodDb = path.join(os.tmpdir(), 'jowda-prod-' + Date.now() + '.db');
    const prod = await boot({ dbPath: prodDb, port: 0, host: '127.0.0.1', dev: false, log: { log() {}, error: console.error } });
    const prodBase = 'http://127.0.0.1:' + prod.server.address().port;
    try {
      const outboxRes = await fetch(prodBase + '/api/dev/outbox');
      check('with dev mode off the outbox endpoint does not exist', outboxRes.status === 404);
      const signupRes = await fetch(prodBase + '/api/auth/signup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'customer', name: 'انتاج', email: 'prod@example.com', password: 'strongpass1' }),
      });
      const signupBody = await signupRes.json();
      check('with dev mode off no verification link is returned to the browser',
        signupRes.status === 200 && signupBody.devVerifyLink === undefined, signupBody.devVerifyLink);
    } finally {
      prod.server.close();
      try { prod.db.close(); } catch (e) { /* ignore */ }
      try { fs.unlinkSync(prodDb); } catch (e) { /* ignore */ }
    }

    section('a company can work in installation and maintenance');
    const both = client(base);
    const bothSignup = await both.post('/api/auth/signup', {
      role: 'company', name: 'مدير الشركة', email: 'both@example.com', password: 'strongpass1',
      company: { name: 'شركة التركيب والصيانة', categoryId: 'elevators', activityType: 'both', district: 'العليا', cr: '7010999888' },
    });
    check('signup with «both» creates both activity types',
      bothSignup.status === 200 && bothSignup.data.company.types.sort().join(',') === 'installation,maintenance',
      bothSignup.data.company && bothSignup.data.company.types);
    const bothId = bothSignup.data.company.id;
    const bothToken = (await anon.get('/api/dev/outbox?to=both@example.com')).data.messages[0].link.split('token=')[1];
    await both.post('/api/auth/verify', { token: bothToken });
    for (const kind of ['cr', 'baladi', 'industrial', 'safety']) {
      await both.post('/api/company/licences', { kind, no: 'B-' + kind, issuer: 'جهة', expires: '2028-01-01', source: 'manual' });
    }
    const bothQueue = await admin.get('/api/admin/licences?review=pending');
    for (const item of bothQueue.data.items.filter((i) => i.company && i.company.id === bothId)) {
      await admin.post(`/api/admin/licences/${item.id}/review`, { decision: 'approved' });
    }
    const bothProfile = await anon.get('/api/companies/' + bothId);
    check('approved on both sets → eligible for installation and maintenance',
      bothProfile.data.company.eligibility.installation === true && bothProfile.data.company.eligibility.maintenance === true,
      bothProfile.data.company.eligibility);

    section('trial hardening: owner login, demo logins locked, no public outbox');
    const hardDb = path.join(os.tmpdir(), 'jowda-hard-' + Date.now() + '.db');
    const hard = await boot({
      dbPath: hardDb, port: 0, host: '127.0.0.1', dev: false, trial: true,
      ownerEmail: 'owner@example.com', ownerPassword: 'OwnerPass!2345', lockDemo: true,
      log: { log() {}, error: console.error },
    });
    const hardBase = 'http://127.0.0.1:' + hard.server.address().port;
    const hardClient = client(hardBase);
    try {
      const demo = await hardClient.post('/api/auth/login', { email: 'admin@jowda.test', password: 'Demo!2026' });
      check('the published demo password no longer works', demo.status === 401, demo.status);
      const demoCo = await hardClient.post('/api/auth/login', { email: 'c1@jowda.test', password: 'Demo!2026' });
      check('seeded company logins are locked too', demoCo.status === 401);
      const owner = await hardClient.post('/api/auth/login', { email: 'owner@example.com', password: 'OwnerPass!2345' });
      check('the owner account signs in as admin', owner.status === 200 && owner.data.user.role === 'admin', owner.data);
      const outbox = await fetch(hardBase + '/api/dev/outbox');
      check('no public outbox endpoint in the trial build', outbox.status === 404);
      const su = await hardClient.post('/api/auth/signup', {
        role: 'customer', name: 'زائر التجربة', email: 'visitor@example.com', password: 'visitorpass1',
      });
      check('a visitor can still sign up and gets his own verification link', su.status === 200 && !!su.data.devVerifyLink);
      const vToken = su.data.devVerifyLink.split('token=')[1];
      const vOk = await hardClient.post('/api/auth/verify', { token: vToken });
      check('that link verifies the new account', vOk.status === 200 && vOk.data.user.emailVerified === true);
      const others = await fetch(hardBase + '/api/companies');
      check('demo data is still there for the walkthrough', others.status === 200 &&
        (await others.json()).total === 12);
    } finally {
      hard.server.close();
      try { hard.db.close(); } catch (e) { /* ignore */ }
      try { fs.unlinkSync(hardDb); } catch (e) { /* ignore */ }
    }

    section('sessions and storage');
    await customer.post('/api/auth/logout', {});
    const afterLogout = await customer.get('/api/me');
    check('logout clears the session', afterLogout.data.user === null);
    const stored = db.prepare("SELECT pass_hash FROM users WHERE email = 'customer@jowda.test'").get().pass_hash;
    check('passwords are stored as scrypt hashes, never plaintext',
      stored.startsWith('scrypt$') && !stored.includes('Demo!2026'), stored.slice(0, 24));
    const auditCount = db.prepare('SELECT COUNT(*) AS n FROM audit').get().n;
    check('approvals and submissions are audited', auditCount >= 8, auditCount);

    section('result');
    console.log(`  ${passed} passed, ${failed} failed`);
    if (failed) {
      console.log('\nfailures:');
      failures.forEach((f) => console.log('  - ' + f));
    }
  } catch (err) {
    console.error('\nTEST CRASH', err);
    failed += 1;
  } finally {
    server.close();
    try { db.close(); } catch (e) { /* ignore */ }
    try { fs.unlinkSync(dbPath); } catch (e) { /* ignore */ }
    try { fs.unlinkSync(dbPath + '-wal'); } catch (e) { /* ignore */ }
    try { fs.unlinkSync(dbPath + '-shm'); } catch (e) { /* ignore */ }
    process.exit(failed ? 1 : 0);
  }
})();
