/* JOWDA — admin: licence approval queue, sections manager, companies and requests */
(async function () {
  const el = (id) => document.getElementById(id);
  const state = { review: 'pending', licences: [], counts: {}, companies: [], requests: [], categories: [] };

  await API.boot({ roles: ['admin'] });

  async function load() {
    const [lic, comps, reqs, cats] = await Promise.all([
      API.get('/api/admin/licences?review=' + state.review),
      API.get('/api/admin/companies'),
      API.get('/api/admin/requests'),
      API.get('/api/categories'),
    ]);
    state.licences = lic.items;
    state.counts = lic.counts;
    state.companies = comps.companies;
    state.requests = reqs.requests;
    state.categories = cats.categories;
  }

  function renderStats() {
    el('sPending').textContent = state.counts.pending || 0;
    el('sApproved').textContent = state.counts.approved || 0;
    el('sRejected').textContent = state.counts.rejected || 0;
    const affected = new Set(state.licences.filter((l) => l.review === 'pending').map((l) => l.company && l.company.id));
    el('sCompanies').textContent = state.review === 'pending' ? affected.size : '—';
    el('count').textContent = state.licences.length + ' مستند';
  }

  function renderQueue() {
    const box = el('queue');
    if (!state.licences.length) {
      box.innerHTML = '<div class="card empty">مافيش مستندات في القائمة دي.</div>';
      return;
    }
    box.innerHTML = state.licences.map((it, i) => {
      const when = it.submittedAt ? new Date(it.submittedAt).toLocaleString('ar-SA') : '—';
      return `<div class="q-item">
        <div class="q-top">
          <div class="q-doc">${it.docThumb
            ? `<img src="${it.docThumb}" alt="صورة المستند">`
            : '<span class="tiny muted">مفيش صورة</span>'}</div>
          <div style="flex:1;min-width:0">
            <div class="row between" style="align-items:flex-start;gap:10px;flex-wrap:wrap">
              <div>
                <div style="font-family:var(--font-head);font-size:16px;font-weight:600">${UI.esc(it.company ? it.company.name : '—')}</div>
                <div class="tiny muted">${UI.esc(it.company && it.company.category || '—')} · سجل تجاري ${UI.esc(it.company && it.company.cr || '—')} · ${UI.esc(UI.typesLabel(it.company && it.company.types))}</div>
              </div>
              ${UI.badge(it.status)}
            </div>
            <div class="kv">
              <div><div class="k">نوع المستند</div><div class="v">${UI.esc(it.label)}</div></div>
              <div><div class="k">رقم الرخصة</div><div class="v mono">${UI.esc(it.no || '—')}</div></div>
              <div><div class="k">الجهة المُصدِرة</div><div class="v">${UI.esc(it.issuer || '—')}</div></div>
              <div><div class="k">تاريخ الانتهاء</div><div class="v">${UI.fmtDate(it.expires)}</div></div>
            </div>
            <div class="row gap12" style="margin-top:10px;flex-wrap:wrap">
              <span class="tiny muted">${it.source === 'qr' ? 'ممسوح بQR' : 'مرفوع يدويًا'} · ${UI.esc(when)}${it.submittedBy ? ' · ' + UI.esc(it.submittedBy) : ''}</span>
              ${it.reviewNote ? `<span class="tiny" style="color:var(--bad)">ملاحظة: ${UI.esc(it.reviewNote)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="q-actions" style="align-items:center;gap:8px;flex-wrap:wrap">
          <input class="input" data-note="${it.id}" type="text" placeholder="ملاحظة للمراجعة (اختياري)" style="max-width:280px">
          ${it.review !== 'approved' ? `<button class="btn btn--sm" data-act="approved" data-id="${it.id}">اعتماد</button>` : ''}
          ${it.review !== 'rejected' ? `<button class="btn btn--sm btn--ghost" data-act="rejected" data-id="${it.id}">رفض</button>` : ''}
          <span class="tiny muted" style="margin-inline-start:auto">الاعتماد بيغيّر حالة الشركة فورًا في الخريطة وصفحة الشركة</span>
        </div>
      </div>`;
    }).join('');

    box.querySelectorAll('[data-act]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.id;
        const note = (box.querySelector(`[data-note="${id}"]`) || {}).value || '';
        btn.disabled = true;
        try {
          const res = await API.post(`/api/admin/licences/${id}/review`, { decision: btn.dataset.act, note });
          UI.toast(btn.dataset.act === 'approved'
            ? 'تم الاعتماد — حالة ' + (res.company ? res.company.name : 'الشركة') + ' بقت: ' + (res.company ? res.company.badge.ar : '')
            : 'تم الرفض — الشركة محتاجة ترفع مستند تاني');
          await load();
          renderAll();
        } catch (e) {
          UI.toast(e.message, 'bad');
          btn.disabled = false;
        }
      };
    });
  }

  function renderCats() {
    el('catList').innerHTML = state.categories.map((c) => {
      const n = ((c.requirements || {}).installation || (c.requirements || {}).maintenance || []).length;
      return `<span class="cat-pill">${UI.esc(c.ar)}<span class="n">${n} تراخيص · ${c.companyCount || 0} شركة</span>
        <button class="x" data-toggle="${c.id}" data-active="${c.active ? 1 : 0}" title="${c.active ? 'إيقاف القسم' : 'تشغيل القسم'}">${c.active ? '✕' : '↺'}</button></span>`;
    }).join('');
    el('catList').querySelectorAll('[data-toggle]').forEach((b) => {
      b.onclick = async () => {
        try {
          await API.patch('/api/admin/categories/' + b.dataset.toggle, { active: b.dataset.active !== '1' });
          UI.toast(b.dataset.active === '1' ? 'اتوقف القسم — مبقاش ظاهر للعملاء' : 'اتشغّل القسم تاني');
          await load();
          renderAll();
        } catch (e) { UI.toast(e.message, 'bad'); }
      };
    });
  }

  function renderCompanies() {
    el('companies').innerHTML = state.companies.length ? `<div class="tbl-scroll"><table class="tbl">
      <thead><tr><th>الشركة</th><th>القسم</th><th>الأنشطة</th><th>تراخيص</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${state.companies.map((c) => `<tr>
        <td><b style="font-weight:600">${UI.esc(c.name)}</b><div class="tiny muted mono">${UI.esc(c.cr || '—')}</div></td>
        <td class="tiny">${UI.esc(c.categoryName)}</td>
        <td class="tiny">${UI.esc(UI.typesLabel(c.types))}</td>
        <td class="tiny">${c.licenceCount}</td>
        <td>${UI.badge(c.badge)}${UI.nearestLine(c.badge)}</td>
        <td><a class="tiny" style="color:var(--brass)" href="profile.html?c=${encodeURIComponent(c.id)}">الملف</a></td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="empty">مافيش شركات مسجّلة.</div>';
  }

  function renderRequests() {
    el('requests').innerHTML = state.requests.length ? `<div class="tbl-scroll"><table class="tbl">
      <thead><tr><th>الطلب</th><th>القسم</th><th>النشاط</th><th>الحي</th><th>على الخريطة</th><th>وصل لـ</th><th>عروض</th><th>العميل</th></tr></thead>
      <tbody>${state.requests.map((r) => `<tr>
        <td><b style="font-weight:600">${UI.esc(r.title)}</b><div class="tiny muted">${UI.esc(r.ref)} · ${UI.fmtDate(r.createdAt)}</div></td>
        <td class="tiny">${UI.esc(r.categoryName)}</td>
        <td class="tiny">${r.activity === 'installation' ? 'تركيب' : 'صيانة'}</td>
        <td class="tiny">${UI.esc(r.district)}</td>
        <td class="tiny">${r.onMap ? '<span class="chip chip--ok">ظاهر</span>' : '<span class="chip chip--miss">مخفي</span>'}</td>
        <td class="tiny">${r.deliveredCount}</td>
        <td class="tiny">${r.quotes.length}</td>
        <td class="tiny">${UI.esc(r.customer ? r.customer.name : '—')}<div class="tiny muted mono">${UI.esc(r.customer && r.customer.phone || '')}</div></td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="empty">مافيش طلبات لسه.</div>';
  }

  function renderAll() {
    renderStats();
    renderQueue();
    renderCats();
    renderCompanies();
    renderRequests();
  }

  /* sections form */
  const form = el('catForm');
  el('addCatBtn').onclick = () => { form.hidden = false; el('catName').focus(); };
  el('catCancel').onclick = () => { form.hidden = true; form.reset(); el('catInst').checked = true; };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = el('catName').value.trim();
    if (!name) return;
    const types = [];
    if (el('catInst').checked) types.push('installation');
    if (el('catMaint').checked) types.push('maintenance');
    if (!types.length) { UI.toast('اختار نوع نشاط واحد على الأقل', 'bad'); return; }
    const keys = [...form.querySelectorAll('[data-lic]')].filter((x) => x.checked).map((x) => x.dataset.lic);
    if (!keys.length) { UI.toast('اختار ترخيص واحد على الأقل', 'bad'); return; }
    try {
      const res = await API.post('/api/admin/categories', {
        ar: name, types, requirementKeys: keys, extraLicence: el('catExtraLic').value.trim() || null,
      });
      UI.toast('اتضاف قسم «' + res.category.ar + '» — ظاهر دلوقتي في الرئيسية والخريطة وطلب جديد');
      form.hidden = true; form.reset(); el('catInst').checked = true;
      await load();
      renderAll();
    } catch (ex) { UI.toast(ex.message, 'bad'); }
  });

  el('filter').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('#filter button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    state.review = b.dataset.f;
    await load();
    renderAll();
  });

  try {
    await load();
  } catch (e) {
    el('queue').innerHTML = `<div class="card empty">${UI.esc(e.message)}</div>`;
    return;
  }
  renderAll();
})();
