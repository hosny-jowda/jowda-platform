/* JOWDA — public site pages: services, companies directory, contact form */
(async function () {
  const page = document.body.dataset.page;
  const el = (id) => document.getElementById(id);
  const ico = (n) => n.replace(/^ال/, '').charAt(0);

  async function categories() {
    try {
      const { categories: cats } = await API.get('/api/categories');
      return cats;
    } catch (e) {
      return [];
    }
  }

  async function companies() {
    try {
      const { companies: rows } = await API.get('/api/companies');
      return rows;
    } catch (e) {
      return [];
    }
  }

  /* -- خدمات البناء: the four sections, straight from the admin-managed list -- */
  if (page === 'services') {
    const [cats, comps] = await Promise.all([categories(), companies()]);
    const counts = {};
    comps.forEach((c) => { counts[c.category] = (counts[c.category] || 0) + 1; });
    const box = el('svcGrid');
    if (box) {
      box.innerHTML = cats.length ? cats.map((c) =>
        `<a class="svc" href="companies.html?cat=${encodeURIComponent(c.id)}">
          <div class="ico">${UI.esc(ico(c.ar))}</div>
          <h3>${UI.esc(c.ar)}</h3>
          <p>${UI.esc(c.blurb || 'شركات مرخّصة في القسم ده')}</p>
          <div class="meta"><span>${UI.arNum(counts[c.id] || 0)} شركات مسجّلة</span><span>اعرض الشركات ←</span></div>
        </a>`).join('') : '<div class="card empty">مفيش أقسام متاحة دلوقتي.</div>';
    }
    const chips = el('svcChips');
    if (chips) {
      chips.innerHTML = cats.map((c) =>
        `<a class="chip-btn" href="companies.html?cat=${encodeURIComponent(c.id)}">${UI.esc(c.ar)}</a>`).join('');
    }
  }

  /* -- الشركات: public directory with the licence state of every company -- */
  if (page === 'companies') {
    const [cats, comps] = await Promise.all([categories(), companies()]);
    const params = new URLSearchParams(location.search);
    let activeCat = params.get('cat') || '';
    let term = '';

    const chips = el('coChips');
    const renderChips = () => {
      if (!chips) return;
      chips.innerHTML = [`<button type="button" class="chip-btn${activeCat ? '' : ' on'}" data-cat="">كل الأقسام</button>`]
        .concat(cats.map((c) =>
          `<button type="button" class="chip-btn${activeCat === c.id ? ' on' : ''}" data-cat="${UI.esc(c.id)}">${UI.esc(c.ar)}</button>`))
        .join('');
      chips.querySelectorAll('[data-cat]').forEach((b) => {
        b.onclick = () => { activeCat = b.dataset.cat; renderChips(); render(); };
      });
    };

    const render = () => {
      const list = el('coList');
      if (!list) return;
      const rows = comps.filter((c) =>
        (!activeCat || c.category === activeCat) &&
        (!term || c.name.includes(term) || (c.district || '').includes(term)));
      el('coCount').textContent = UI.arNum(rows.length) + ' شركة';
      list.innerHTML = rows.length ? rows.map((c) => {
        const ok = c.badge && c.badge.code === 'ok';
        return `<a class="co-row" href="profile.html?id=${encodeURIComponent(c.id)}">
          <span class="co-mark${ok ? '' : ' co-mark--off'}">${UI.esc(ico(c.name))}</span>
          <span class="co-main">
            <span class="co-name">${UI.esc(c.name)}</span>
            <span class="co-sub">${UI.esc(c.categoryName || '')} · ${UI.esc(c.district || '')}${c.shortAddress ? ' · ' + UI.esc(c.shortAddress) : ''}</span>
          </span>
          <span class="co-side">
            ${UI.badge(c.badge)}
            <span class="tiny">${c.ratingCount ? '★ ' + UI.arNum(c.ratingAvg.toFixed(1)) + ' (' + UI.arNum(c.ratingCount) + ')' : 'بدون تقييم'}</span>
          </span>
        </a>`;
      }).join('') : '<div class="card empty">مفيش شركات مطابقة للبحث.</div>';
    };

    renderChips();
    render();
    const input = el('coSearch');
    if (input) input.oninput = () => { term = input.value.trim(); render(); };
  }

  /* -- تسجيل الشركات: the licences each section asks for -- */
  if (page === 'register-company' && el('reqCards')) {
    const cats = await categories();
    el('reqCards').innerHTML = cats.map((c) => {
      const set = c.requirements || {};
      const types = (c.types || ['installation']).map((t) => (t === 'installation' ? 'تركيب' : 'صيانة'));
      const lic = (set.installation || set.maintenance || []).map((r) =>
        `<li><span class="tick">✓</span>${UI.esc(r.ar.replace(' — تركيب', ''))}</li>`).join('');
      return `<div class="type-card">
        <div class="row between"><h3>${UI.esc(c.ar)}</h3><span class="chip">${UI.esc(types.join(' و '))}</span></div>
        <ul>${lic}</ul>
        <div class="tiny muted" style="margin-top:10px">${UI.arNum((set.installation || []).length)} تراخيص مطلوبة لكل شركة في القسم ده</div>
      </div>`;
    }).join('');
  }

  /* -- تواصل معنا -- */
  if (page === 'contact') {
    const form = el('contactForm');
    if (form) {
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const msg = el('contactMsg');
        const btn = el('contactBtn');
        btn.disabled = true;
        msg.textContent = 'بنبعت…';
        try {
          await API.post('/api/contact', {
            name: el('cName').value.trim(),
            phone: el('cPhone').value.trim(),
            email: el('cEmail').value.trim(),
            subject: el('cSubject').value.trim(),
            body: el('cBody').value.trim(),
          });
          form.reset();
          msg.textContent = 'تم استلام رسالتك. فريق جودة هيرد عليك في أقرب وقت.';
        } catch (e) {
          msg.textContent = e.message;
        } finally {
          btn.disabled = false;
        }
      };
    }
  }
})();
