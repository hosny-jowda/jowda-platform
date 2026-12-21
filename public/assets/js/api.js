/* JOWDA — the only place the pages talk to the server.
 *
 * Every page loads this first. It owns: the JSON calls, the session state,
 * the nav bar's account chip, and the redirect to login when a page needs a
 * role the visitor does not have.
 */
window.API = (function () {
  async function call(method, path, body) {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error && data.error.message) || 'حصل خطأ — جرّب تاني');
      err.status = res.status;
      err.code = data && data.error && data.error.code;
      err.extra = data && data.error;
      throw err;
    }
    return data;
  }

  const get = (path) => call('GET', path);
  const post = (path, body) => call('POST', path, body);
  const patch = (path, body) => call('PATCH', path, body);

  let cached = null;
  async function me(force) {
    if (!force && cached) return cached;
    try { cached = await get('/api/me'); } catch (e) { cached = { user: null, company: null }; }
    return cached;
  }

  function loginUrl(next) {
    const target = next || (location.pathname.split('/').pop() + location.search);
    return 'login.html?next=' + encodeURIComponent(target);
  }

  /* Page guard: await API.boot({ roles: ['company'] }) */
  async function boot({ roles, next } = {}) {
    const state = await me(true);
    if (roles && (!state.user || !roles.includes(state.user.role))) {
      location.href = loginUrl(next);
      return new Promise(() => {});           // stop the page while it navigates
    }
    nav(state);
    return state;
  }

  async function logout() {
    await post('/api/auth/logout', {});
    cached = null;
    location.href = 'index.html';
  }

  function nav(state) {
    const bar = document.querySelector('.nav');
    if (!bar) return;
    document.querySelectorAll('[data-need-role]').forEach((el) => {
      const roles = el.dataset.needRole.split(',');
      el.style.display = state.user && roles.includes(state.user.role) ? '' : 'none';
    });
    const old = document.getElementById('authNav');
    if (old) old.remove();
    const box = document.createElement('span');
    box.id = 'authNav';
    box.style.cssText = 'display:inline-flex;align-items:center;gap:10px;margin-inline-start:6px';
    if (state.user) {
      const home = state.user.role === 'company' ? 'company.html'
        : state.user.role === 'admin' ? 'admin.html' : 'requests.html';
      box.innerHTML = `<a href="${home}" style="white-space:nowrap">${UI.esc(state.user.name)}</a>` +
        `<button class="btn btn--sm btn--ghost" id="logoutBtn" type="button">خروج</button>`;
      bar.appendChild(box);
      document.getElementById('logoutBtn').onclick = logout;
    } else {
      box.innerHTML = '<a href="login.html">دخول</a><a class="btn btn--sm" href="login.html#company">سجّل شركتك</a>';
      bar.appendChild(box);
    }
  }

  /* The "confirm your email" strip — shown until the account is verified. */
  function verifyBanner(state) {
    if (!state.user || state.user.emailVerified) return '';
    return `<div class="notice notice--warn" id="verifyBanner" style="margin-bottom:16px">
      <b>أكّد بريدك الإلكتروني</b> — بعتنا رابط تأكيد على ${UI.esc(state.user.email)}. لازم تأكّده قبل نشر طلب أو رفع ترخيص.
      <button class="btn btn--sm btn--ghost" id="resendVerify" type="button" style="margin-inline-start:8px">ابعته تاني</button>
      <span class="tiny muted" id="verifyHint"></span>
    </div>`;
  }

  function wireVerifyBanner(state) {
    const btn = document.getElementById('resendVerify');
    if (!btn) return;
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const r = await post('/api/auth/resend', {});
        const hint = document.getElementById('verifyHint');
        if (r.devVerifyLink) {
          hint.innerHTML = ` <a href="${r.devVerifyLink}" style="color:var(--brass)">رابط التأكيد (وضع التطوير)</a>`;
        } else {
          hint.textContent = ' اتبعت.';
        }
      } catch (e) {
        UI.toast(e.message, 'bad');
      } finally { btn.disabled = false; }
    };
  }

  return { call, get, post, patch, me, boot, nav, logout, verifyBanner, wireVerifyBanner, loginUrl };
})();
