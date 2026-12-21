/* JOWDA — map page: companies, public request pins, new request (audience + privacy) */
(async function () {
  const params = new URLSearchParams(location.search);
  const state = {
    me: null,
    categories: [],
    companies: [],
    pins: [],
    myRequests: [],
    cat: params.get('cat') || 'all',
    activity: 'all',
    selected: null,
  };

  const el = (id) => document.getElementById(id);
  const eligible = (c, activity) => {
    if (activity === 'all') return c.eligible;
    return activity === 'installation' ? c.badge.installation : c.badge.maintenance;
  };

  /* ---------- load ---------- */
  let boot;
  try {
    boot = await API.boot({});
  } catch (e) { boot = { user: null }; }
  state.me = boot;

  async function load() {
    const [cats, comps, pins] = await Promise.all([
      API.get('/api/categories'),
      API.get('/api/companies'),
      API.get('/api/map/requests'),
    ]);
    state.categories = cats.categories;
    state.companies = comps.companies;
    state.pins = pins.pins;
    if (boot.user && boot.user.role !== 'company') {
      try { state.myRequests = (await API.get('/api/requests')).requests; } catch (e) { state.myRequests = []; }
    }
  }

  /* ---------- render ---------- */
  function renderCats() {
    const counts = {};
    state.companies.forEach((c) => { counts[c.category] = (counts[c.category] || 0) + 1; });
    el('cats').innerHTML =
      `<button class="cat-chip ${state.cat === 'all' ? 'on' : ''}" data-cat="all">كل الأقسام<span class="n">${state.companies.length}</span></button>` +
      state.categories.map((c) =>
        `<button class="cat-chip ${state.cat === c.id ? 'on' : ''}" data-cat="${c.id}">${UI.esc(c.ar)}<span class="n">${counts[c.id] || 0}</span></button>`).join('');
  }

  function visible(c) {
    const catOk = state.cat === 'all' || c.category === state.cat;
    const typeOk = state.activity === 'all' || c.types.includes(state.activity);
    return catOk && typeOk;
  }

  function render() {
    const pinsBox = el('pins');
    const list = el('list');
    pinsBox.innerHTML = '';
    list.innerHTML = '';
    const shown = state.companies.filter(visible);
    let okCount = 0;

    shown.forEach((c) => {
      if (eligible(c, state.activity)) okCount++;
      const type = state.activity === 'all' ? (c.types.includes('installation') ? 'installation' : 'maintenance') : state.activity;
      /* chips follow the activity filter: installation and maintenance have
         their own required set (only the industrial-security wording differs today) */
      const rows = (c.complianceByActivity && c.complianceByActivity[type]
        ? c.complianceByActivity[type] : c.compliance).rows;
      const tone = c.badge.tone;

      const pin = document.createElement('button');
      pin.className = `pin ${tone === 'ok' ? 'pin--ok' : tone === 'warn' ? 'pin--warn' : 'pin--bad'}${state.selected === c.id ? ' on' : ''}`;
      pin.style.insetInlineStart = c.x + '%';
      pin.style.top = c.y + '%';
      pin.innerHTML = '<span class="halo"></span>' + UI.esc(UI.initials(c.name));
      pin.title = c.name;
      pin.onclick = () => select(c.id);
      pinsBox.appendChild(pin);

      const chips = rows.map((r) => {
        const code = r.status.code;
        const cls = code === 'valid' ? 'chip chip--ok' : (code === 'expiring' || code === 'pending') ? 'chip chip--warn' : 'chip chip--miss';
        const dot = code === 'valid' ? 'var(--ok)' : (code === 'expiring' || code === 'pending') ? 'var(--warn)' : 'var(--bad)';
        let label = r.ar.replace('رخصة ', '').replace('الرقم الموحد', 'رقم موحد').replace(' — تركيب', '').replace(' — صيانة', '');
        if (r.status.code === 'expiring' && r.status.days != null) label += ' · ' + UI.remaining(r.status.days);
        if (r.status.code === 'expired' && r.status.days != null) label += ' · منتهية';
        return `<span class="${cls}" title="${UI.esc(r.ar)} — ${UI.esc(UI.statusText(r.status))}"><span style="width:6px;height:6px;border-radius:50%;background:${dot};display:inline-block"></span>${UI.esc(label)}</span>`;
      }).join('');

      const card = document.createElement('div');
      card.className = `co-card${state.selected === c.id ? ' on' : ''}${tone === 'ok' ? '' : ' co-card--off'}`;
      card.innerHTML = `
        <div class="co-top">
          <div class="co-ava ${tone === 'ok' ? '' : 'co-ava--off'}">${UI.esc(UI.initials(c.name))}</div>
          <div style="flex:1">
            <div class="co-name">${UI.esc(c.name)}</div>
            <div class="co-meta">${UI.esc(c.categoryName)} · ${UI.esc(c.district)}${c.shortAddress ? ' · ' + UI.esc(c.shortAddress) : ''} · ${UI.esc(UI.typesLabel(c.types))}${c.ratingCount ? ' · تقييم ' + UI.ratingNum(c.ratingAvg) + ' (' + UI.arNum(c.ratingCount) + ')' : (c.rating ? ' · تقييم ' + UI.arNum(c.rating) : '')}</div>
          </div>
          ${UI.badge(c.badge)}
        </div>
        <div class="lic-chips">${chips}</div>
        <div class="co-foot">
          <span class="tiny muted">${c.licenceCount} تراخيص على الملف${c.jobs ? ' · ' + c.jobs + ' عمل منجز' : ''}</span>
          <span class="row gap8" style="align-items:center;flex:0 0 auto">
            <a class="tiny" href="profile.html?c=${encodeURIComponent(c.id)}" style="color:var(--brass);white-space:nowrap">ملف الشركة</a>
            ${eligible(c, type)
              ? `<button class="btn btn--sm" data-quote="${c.id}">اطلب عرض سعر</button>`
              : tone === 'warn'
                ? '<span class="chip chip--warn" style="white-space:nowrap">بانتظار الاعتماد</span>'
                : '<span class="chip chip--miss" style="white-space:nowrap">مش مؤهّلة</span>'}
          </span>
        </div>`;
      card.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.stopPropagation()));
      const q = card.querySelector('[data-quote]');
      if (q) q.addEventListener('click', (e) => {
        e.stopPropagation();
        openRequest({ category: c.category, companyIds: [c.id], audience: 'picked' });
      });
      card.onclick = () => select(c.id);
      list.appendChild(card);
    });

    /* public request pins; the visitor's own request is labelled طلبك */
    const mine = new Set(state.myRequests.filter((r) => r.onMap && r.status === 'open').map((r) => r.ref));
    state.pins.forEach((p) => {
      if (state.cat !== 'all' && p.category !== state.cat) return;
      const pin = document.createElement('div');
      pin.className = 'pin pin--req';
      pin.style.insetInlineStart = p.x + '%';
      pin.style.top = p.y + '%';
      const tag = mine.has(p.ref) ? 'طلبك' : 'طلب';
      pin.innerHTML = `<span class="tag">${tag} · ${UI.esc(p.categoryName)}</span>R`;
      pin.title = `${p.categoryName} — ${p.district} (${p.ref})`;
      pinsBox.appendChild(pin);
    });

    const secName = state.cat === 'all' ? 'كل الأقسام' : (state.categories.find((c) => c.id === state.cat) || {}).ar;
    el('count').textContent = shown.length + ' شركات في النطاق';
    el('stats').textContent = okCount + ' من ' + shown.length + ' مؤهلة';
    el('sectionNote').textContent = shown.length ? ('قسم ' + secName) : ('مفيش شركات مسجّلة في قسم ' + secName + ' لسه');
    if (!shown.length) list.innerHTML = '<div class="card empty">مفيش شركات مطابقة للفلتر ده.</div>';
  }

  function select(id) {
    state.selected = state.selected === id ? null : id;
    render();
  }

  /* ---------- the visitor's latest request banner ---------- */
  function renderMyRequestNote() {
    const note = el('reqNote');
    const req = state.myRequests.find((r) => r.status === 'open');
    const chip = el('reqChip');
    if (chip) chip.hidden = !req;
    if (!req) { note.hidden = true; return; }
    note.hidden = false;
    note.className = 'req-note';
    const aud = req.audience === 'all' ? 'كل الشركات المؤهّلة في قسم ' + req.categoryName
      : req.audience === 'picked' ? req.targets.length + ' شركة مختارة'
        : 'كل الشركات المؤهّلة + ' + req.targets.length + ' مختارة';
    note.innerHTML = `<b>طلبك ${UI.esc(req.ref)}:</b> ${UI.esc(req.title)} — ${UI.esc(req.district)}.<br>` +
      `${aud} · اتبعت لـ <b>${req.deliveredCount}</b> شركة مؤهّلة · ${req.quotes.length} عرض وصل. ` +
      (req.onMap ? 'ظاهر على الخريطة بعلامة «طلبك».' : 'مخفي من الخريطة — الشركات اللي اتبعت لها بس هي اللي شايفاه.') +
      ' <a href="requests.html" style="color:var(--brass)">كل طلباتي</a>';
    el('reqTitle').textContent = req.title + ' — ' + req.district;
    el('reqSub').textContent = `${req.ref} · ${req.categoryName} · ${req.quotes.length} عرض`;
  }

  /* ---------- new request dialog ---------- */
  const dlg = el('reqDlg');
  const reqCat = el('reqCat');
  const reqType = el('reqType');
  const pickWrap = el('pickWrap');
  const pickList = el('pickList');
  const mapSw = el('mapSw');
  let audience = 'all';
  let onMap = true;
  const picked = new Set();

  function fillTypeOptions() {
    const cat = state.categories.find((c) => c.id === reqCat.value);
    const types = (cat && cat.types) || ['installation'];
    reqType.innerHTML = types.map((t) => `<option value="${t}">${t === 'installation' ? 'تركيب' : 'صيانة'}</option>`).join('');
    renderPicker();
  }

  function candidates() {
    return state.companies.filter((c) => c.category === reqCat.value && c.types.includes(reqType.value));
  }

  function renderPicker() {
    const list = candidates();
    pickList.innerHTML = list.length ? list.map((c) => {
      const ok = eligible(c, reqType.value);
      return `<label class="pick-row ${ok ? '' : 'off'}">
        <input type="checkbox" data-pick="${c.id}" ${picked.has(c.id) ? 'checked' : ''} ${ok ? '' : 'disabled'}>
        <span class="nm">${UI.esc(c.name)}<span class="sub">${UI.esc(c.district)} · ${UI.esc(c.badge.ar)}</span></span>
        <span class="tiny muted">${ok ? 'مؤهّلة' : 'مش مؤهّلة'}</span></label>`;
    }).join('') : '<div class="pick-row off">مفيش شركات مسجّلة في القسم ده لسه</div>';
    pickList.querySelectorAll('[data-pick]').forEach((cb) => {
      cb.onchange = () => {
        if (cb.checked) picked.add(cb.dataset.pick); else picked.delete(cb.dataset.pick);
        updateSummary();
      };
    });
    updateSummary();
  }

  function audienceCount() {
    const list = candidates();
    const ok = list.filter((c) => eligible(c, reqType.value));
    if (audience === 'all') return ok.length;
    if (audience === 'picked') return [...picked].filter((id) => ok.some((c) => c.id === id)).length;
    return new Set(ok.map((c) => c.id).concat([...picked])).size;
  }

  function updateSummary() {
    pickWrap.hidden = audience === 'all';
    const n = audienceCount();
    const cat = state.categories.find((c) => c.id === reqCat.value);
    const audTxt = audience === 'all'
      ? `هيتبعت لكل الشركات المؤهّلة في قسم ${cat ? cat.ar : ''} (${n} شركة)`
      : audience === 'picked'
        ? (n ? `هيتبعت لـ ${n} شركة اخترتها` : 'اختار شركة واحدة على الأقل')
        : `هيتبعت لكل الشركات المؤهّلة (${n}) وللشركات اللي اخترتها كمان`;
    el('reqSummary').textContent = audTxt + ' · ' + (onMap ? 'وطلبك ظاهر على الخريطة' : 'وطلبك مش ظاهر على الخريطة');
    mapSw.classList.toggle('on', onMap);
    mapSw.setAttribute('aria-pressed', onMap ? 'true' : 'false');
    el('privacySub').textContent = onMap
      ? 'الشركات في نطاقك تشوف الطلب على الخريطة وتقدم عروضها.'
      : 'محدش هيشوف طلبك على الخريطة — هيتبعت للشركات بس.';
    el('pickHint').textContent = audience === 'picked'
      ? 'اختار الشركات اللي تطلب منها عرض سعر'
      : 'الشركات دي هتتبعت لها نسخة من الطلب كمان';
  }

  function openRequest(opts = {}) {
    if (!state.me.user) {
      location.href = API.loginUrl('map.html' + location.search);
      return;
    }
    if (state.me.user.role === 'company') {
      UI.toast('الحساب ده حساب شركة — اطلب من حساب عميل.', 'bad');
      return;
    }
    onMap = opts.onMap === undefined ? true : !!opts.onMap;
    if (opts.category) reqCat.value = opts.category;
    fillTypeOptions();
    picked.clear();
    if (opts.companyIds) opts.companyIds.forEach((id) => picked.add(id));
    audience = opts.audience || (opts.companyIds && opts.companyIds.length ? 'picked' : 'all');
    document.querySelectorAll('#audSeg button').forEach((x) => x.classList.toggle('on', x.dataset.aud === audience));
    el('reqWhat').value = opts.what || '';
    el('reqDistrict').value = opts.district || '';
    el('reqErr').textContent = '';
    renderPicker();
    updateSummary();
    dlg.showModal();
  }

  reqCat.innerHTML = '';
  function fillCatOptions() {
    reqCat.innerHTML = state.categories.map((c) => `<option value="${c.id}">${UI.esc(c.ar)}</option>`).join('');
  }

  el('newReq').addEventListener('click', () => {
    openRequest({ category: state.cat === 'all' ? undefined : state.cat });
  });

  el('cats').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.cat = b.dataset.cat;
    state.selected = null;
    const url = new URL(location.href);
    if (state.cat === 'all') url.searchParams.delete('cat'); else url.searchParams.set('cat', state.cat);
    history.replaceState(null, '', url);
    renderCats();
    render();
  });

  el('filter').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('#filter button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    state.activity = b.dataset.type;
    state.selected = null;
    render();
  });

  el('audSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    audience = b.dataset.aud;
    document.querySelectorAll('#audSeg button').forEach((x) => x.classList.toggle('on', x.dataset.aud === audience));
    updateSummary();
  });

  mapSw.addEventListener('click', () => { onMap = !onMap; updateSummary(); });
  reqCat.addEventListener('change', () => { picked.clear(); fillTypeOptions(); });
  reqType.addEventListener('change', () => { renderPicker(); });

  el('reqForm').addEventListener('submit', async (e) => {
    const action = e.submitter && e.submitter.value;
    if (action !== 'send') return;
    e.preventDefault();
    const err = el('reqErr');
    err.textContent = '';
    if ((audience === 'picked' || audience === 'both') && picked.size === 0) {
      err.textContent = 'اختار شركة واحدة على الأقل، أو خلّي الجمهور «كل الشركات».';
      return;
    }
    const btn = el('reqSend');
    btn.disabled = true;
    try {
      const res = await API.post('/api/requests', {
        categoryId: reqCat.value,
        activity: reqType.value,
        title: el('reqWhat').value.trim() || (reqType.value === 'installation' ? 'طلب تركيب' : 'طلب صيانة'),
        district: el('reqDistrict').value.trim() || 'العليا',
        audience,
        companyIds: [...picked],
        onMap,
      });
      dlg.close();
      state.cat = reqCat.value;
      state.activity = 'all';
      document.querySelectorAll('#filter button').forEach((b) => b.classList.toggle('on', b.dataset.type === 'all'));
      const url = new URL(location.href);
      url.searchParams.set('cat', state.cat);
      history.replaceState(null, '', url);
      state.myRequests.unshift(res.request);
      renderCats();
      render();
      renderMyRequestNote();
      UI.toast(`الطلب ${res.request.ref} اتبعت لـ ${res.delivered} شركة مؤهّلة`);
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- start ---------- */
  try {
    await load();
  } catch (e) {
    el('list').innerHTML = `<div class="card empty">مش قادر أحمل البيانات: ${UI.esc(e.message)}</div>`;
    return;
  }
  fillCatOptions();
  fillTypeOptions();
  renderCats();
  render();
  renderMyRequestNote();

  /* profile.html sends a visitor here to ask that company for a quote */
  const preset = params.get('company');
  if (preset && state.me.user && state.me.user.role === 'customer') {
    const target = state.companies.find((c) => c.id === preset);
    if (target && eligible(target, target.types.includes('installation') ? 'installation' : 'maintenance')) {
      openRequest({ category: target.category, companyIds: [target.id], audience: 'picked' });
    }
  }

  /* banner when the account still needs an email confirmation */
  if (state.me.user) {
    const main = document.querySelector('main.wrap');
    const holder = document.createElement('div');
    holder.innerHTML = API.verifyBanner(state.me);
    if (holder.firstElementChild) {
      main.insertBefore(holder.firstElementChild, main.firstElementChild);
      API.wireVerifyBanner(state.me);
    }
  }
})();
