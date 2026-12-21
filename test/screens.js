'use strict';
/* JOWDA — screenshot pass over the running app (headless Chrome over CDP).
 *
 *   node test/screens.js [baseUrl] [outDir]
 *
 * Signs in through the real API, sets the session cookie in the browser, then
 * captures each page and reports any console error or failed request. This is
 * the visual check: a page can return 200 and still be broken.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.argv[2] || 'http://127.0.0.1:8099';
const OUT = process.argv[3] || path.join(__dirname, '..', 'shots');
const PORT = 9333 + Math.floor(Math.random() * 200);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(email, password) {
  const res = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error('login failed for ' + email);
  const cookie = (res.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; ');
  const [name, value] = cookie.split('=');
  return { name, value };
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync('/tmp/jowda-chrome-');
  const chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--window-size=1440,1200',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });

  let list = null;
  for (let i = 0; i < 60 && !list; i++) {
    await sleep(250);
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const data = await res.json();
      list = data.find((t) => t.type === 'page');
    } catch (e) { /* not up yet */ }
  }
  if (!list) throw new Error('chrome did not start');

  const ws = new WebSocket(list.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');

  const problems = [];

  async function setCookie(cookie) {
    await cdp.send('Network.clearBrowserCookies');
    if (!cookie) return;
    await cdp.send('Network.setCookie', { name: cookie.name, value: cookie.value, url: BASE + '/', path: '/' });
  }

  async function shot(name, url, { cookie = null, width = 1440, height = 1000, mobile = false, wait = 900 } = {}) {
    await setCookie(cookie);
    cdp.events = [];
    /* set the viewport first, then navigate, then grow the viewport to the full
       content height and capture without a clip: capturing with a clip on an RTL
       page renders shifted in headless Chrome */
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await cdp.send('Page.navigate', { url: BASE + url });
    await sleep(wait);
    const metrics = await cdp.send('Page.getLayoutMetrics');
    const size = metrics.cssContentSize || metrics.contentSize;
    const full = Math.min(Math.ceil(size.height), 5000);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: full, deviceScaleFactor: 1, mobile });
    await sleep(500);
    const errors = cdp.events.filter((e) =>
      (e.method === 'Runtime.exceptionThrown') ||
      (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') ||
      (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
    const failed = cdp.events.filter((e) => e.method === 'Network.loadingFailed');
    if (errors.length || failed.length) {
      problems.push({ page: name, errors: errors.map((e) => JSON.stringify(e.params).slice(0, 300)),
        failed: failed.map((e) => e.params.errorText) });
    }
    const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(OUT, name + '.png');
    fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
    const title = await cdp.send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
    console.log(`${name.padEnd(26)} ${String(full).padStart(5)}px  ${title.result.value}`);
  }

  const customer = await login('customer@jowda.test', 'Demo!2026');
  const company = await login('c1@jowda.test', 'Demo!2026');
  const admin = await login('admin@jowda.test', 'Demo!2026');

  await shot('01-home', '/index.html');
  await shot('02-map-anon', '/map.html');
  await shot('03-map-customer', '/map.html', { cookie: customer });
  /* the new-request dialog: section + audience + privacy switch */
  await setCookie(customer);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: BASE + '/map.html' });
  await sleep(1000);
  await cdp.send('Runtime.evaluate', { expression: "document.getElementById('newReq').click()" });
  await sleep(500);
  const dialogShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, '03b-request-dialog.png'), Buffer.from(dialogShot.data, 'base64'));
  console.log('03b-request-dialog'.padEnd(26) + '  (new request dialog)');

  await shot('04-profile-eligible', '/profile.html?c=c1');
  await shot('05-profile-pending', '/profile.html?c=c6');
  await shot('06-company-dashboard', '/company.html', { cookie: company });
  await shot('07-admin-queue', '/admin.html', { cookie: admin });
  await shot('08-customer-requests', '/requests.html', { cookie: customer });
  await shot('09-login', '/login.html');
  await shot('10-map-mobile', '/map.html', { width: 390, height: 844, mobile: true });
  await shot('11-company-mobile', '/company.html', { cookie: company, width: 390, height: 844, mobile: true });

  ws.close();
  chrome.kill();

  if (problems.length) {
    console.log('\nPROBLEMS:');
    problems.forEach((p) => {
      console.log(' - ' + p.page);
      p.errors.forEach((e) => console.log('   error: ' + e));
      p.failed.forEach((e) => console.log('   failed request: ' + e));
    });
    process.exit(1);
  }
  console.log('\nno console errors, no failed requests');
})();
