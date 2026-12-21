/* JOWDA — public company profile */
(async function () {
  const el = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let company = null;
  let type = 'installation';

  try {
    await API.boot({});
  } catch (e) { /* public page: a visitor with no account still sees the profile */ }

  try {
    const id = params.get('c');
    company = id ? (await API.get('/api/companies/' + encodeURIComponent(id))).company
      : (await API.get('/api/companies')).companies[0];
    if (!company) throw new Error('مفيش شركات مسجّلة لسه');
  } catch (e) {
    document.querySelector('main').innerHTML = `<div class="card empty">${UI.esc(e.message)}</div>`;
    return;
  }

  type = company.types.includes('installation') ? 'installation' : 'maintenance';

  const toneCls = (t) => (t === 'ok' ? 'ok' : t === 'warn' ? 'warn' : t === 'bad' ? 'bad' : 'unknown');

  function renderTabs() {
    el('typeTabs').innerHTML = company.types.map((t) =>
      `<button class="${t === type ? 'on' : ''}" data-type="${t}">${t === 'installation' ? 'تركيب' : 'صيانة'}</button>`).join('');
    el('typeTabs').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      type = b.dataset.type; render();
    };
  }

  function render() {
    el('ava').textContent = UI.initials(company.name);
    el('coName').textContent = company.name;
    el('coMeta').textContent =
      `قسم ${company.categoryName} · ${company.district}، الرياض · ${UI.typesLabel(company.types)}` +
      (company.rating ? ` · تقييم ${company.rating}` : '') + (company.jobs ? ` · ${company.jobs} عمل منجز` : '');

    const badge = el('coBadge');
    badge.className = 'badge badge--' + toneCls(company.badge.tone);
    badge.innerHTML = '<span class="dot"></span>' + UI.esc(company.badge.ar);
    el('ava').className = 'co-logo' + (company.badge.code === 'ok' ? '' : ' co-logo--off');

    const cta = el('cta');
    if (company.eligibility && company.eligibility[type]) {
      cta.textContent = 'اطلب عرض سعر';
      cta.className = 'btn btn--brass btn--sm';
      cta.href = `map.html?cat=${encodeURIComponent(company.category)}&company=${encodeURIComponent(company.id)}`;
    } else {
      cta.textContent = 'مش متاحة للطلبات حاليًا';
      cta.className = 'btn btn--ghost btn--sm';
      cta.href = 'map.html';
    }

    renderTabs();

    const comp = company.complianceByActivity[type];
    el('reqRows').innerHTML = comp.rows.map((r) => {
      const sub = r.licence
        ? `${r.licence.no || '—'} · ${r.licence.issuer || '—'} · ينتهي ${UI.fmtDate(r.licence.expires)}`
        : 'الشركة ما رفعتش المستند لسه';
      return `<div class="req-row">
        <div>
          <div class="req-name">${UI.esc(r.ar)}</div>
          <div class="req-sub">${UI.esc(sub)}</div>
        </div>
        ${UI.badge(r.status)}
      </div>`;
    }).join('');

    el('licCount').textContent = company.licences.length + ' تراخيص';
    el('licRows').innerHTML = company.licences.map((l) => `<tr>
      <td><b style="font-weight:600">${UI.esc(l.label)}</b></td>
      <td class="mono tiny">${UI.esc(l.no || '—')}</td>
      <td class="tiny">${UI.esc(l.issuer || '—')}</td>
      <td class="tiny">${UI.fmtDate(l.expires)}</td>
      <td>${UI.badge(l.status)}</td>
    </tr>`).join('');

    const counts = { valid: 0, expiring: 0, expired: 0, pending: 0 };
    company.licences.forEach((l) => { if (counts[l.status.code] !== undefined) counts[l.status.code]++; });
    el('summary').innerHTML = `
      <div class="badge badge--${toneCls(company.badge.tone)}" style="font-size:13px"><span class="dot"></span>${UI.esc(company.badge.ar)}</div>
      <p class="small muted" style="margin-top:10px;line-height:1.7">${UI.esc(company.badge.detail)}</p>
      <div class="stat-row">
        <div class="stat-box"><div class="n" style="color:var(--ok)">${counts.valid}</div><div class="l">سارية</div></div>
        <div class="stat-box"><div class="n" style="color:var(--warn)">${counts.expiring}</div><div class="l">تنتهي خلال ٣٠ يوم</div></div>
        <div class="stat-box"><div class="n" style="color:var(--bad)">${counts.expired}</div><div class="l">منتهية</div></div>
        <div class="stat-box"><div class="n" style="color:var(--warn)">${counts.pending}</div><div class="l">بانتظار الاعتماد</div></div>
      </div>
      <div class="note-strip">${company.badge.code === 'ok'
        ? 'الشركة مؤهّلة — طلبات العملاء في قسمها بتوصلها.'
        : 'الشركة مش مؤهّلة دلوقتي، فطلبات العملاء ما بتوصلش لها.'}</div>`;
  }

  render();
})();
