/* JOWDA — public company profile */
(async function () {
  const el = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let company = null;
  let reviews = [];
  let type = 'installation';

  try {
    await API.boot({});
  } catch (e) { /* public page: a visitor with no account still sees the profile */ }

  try {
    const id = params.get('c');
    const payload = id ? await API.get('/api/companies/' + encodeURIComponent(id)) : await API.get('/api/companies');
    company = payload.company || payload.companies[0];
    reviews = payload.reviews || [];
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
      (company.ratingCount
        ? ` · تقييم ${UI.ratingNum(company.ratingAvg)} (${UI.arNum(company.ratingCount)} ${company.ratingCount === 1 ? 'تقييم' : 'تقييمات'})`
        : (company.rating ? ` · تقييم ${UI.arNum(company.rating)}` : '')) +
      (company.jobs ? ` · ${UI.arNum(company.jobs)} عمل منجز` : '') +
      (company.badge && company.badge.nearest && company.badge.nearest.days != null
        ? ` · أقرب ترخيص ينتهي بعد ${UI.remaining(company.badge.nearest.days)}` : '');
    const idParts = [];
    if (company.cr) idParts.push('الرقم الموحد ' + company.cr);
    if (company.vat) idParts.push('الرقم الضريبي ' + company.vat);
    if (company.shortAddress) idParts.push('العنوان المختصر ' + company.shortAddress);
    const idLine = el('coIdentity');
    if (idLine) { idLine.textContent = idParts.join(' · '); idLine.style.display = idParts.length ? '' : 'none'; }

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

    const short = company.shortAddress || '';
    el('locShort').textContent = short || 'مش مسجّل';
    el('locShort2').textContent = short || 'الشركة ما سجّلتش عنوانها المختصر';
    el('locDistrict').textContent = company.district || '—';
    el('locMap').href = 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent([company.name, short, company.district, 'الرياض'].filter(Boolean).join(' '));
    el('locMap').style.display = short ? '' : 'none';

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
      ${UI.nearestLine(company.badge, 'small')}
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

  function stars(n) {
    return '<span class="rate-stars" aria-label="' + UI.arNum(n) + ' من ٥">' +
      '★★★★★'.slice(0, n) + '<span class="rate-off">' + '★★★★★'.slice(n) + '</span></span>';
  }

  function renderRatings(eligible) {
    const card = el('ratingsCard');
    if (!card) return;
    if (!reviews.length && !eligible) { card.style.display = 'none'; return; }
    card.style.display = '';
    const avg = company.ratingCount
      ? `<div class="rate-head"><div class="rate-avg">${UI.ratingNum(company.ratingAvg)}</div>
           <div><div>${stars(Math.round(company.ratingAvg))}</div>
           <div class="small muted">${UI.arNum(company.ratingCount)} ${company.ratingCount === 1 ? 'تقييم' : 'تقييمات'} من عملاء</div></div></div>`
      : `<p class="small muted">لسه مفيش تقييمات من عملاء — أول تقييم يظهر هنا.</p>`;
    const list = reviews.map((r) => `<div class="rate-row">
        <div class="rate-row__top">${stars(r.stars)}<span class="small muted">${UI.esc(r.customer)} · ${UI.fmtDate(r.at)}</span></div>
        ${r.note ? `<div class="small">${UI.esc(r.note)}</div>` : ''}
      </div>`).join('');
    const form = eligible ? `<form class="rate-form" id="rateForm">
        <div class="small" style="font-weight:600;margin-bottom:6px">قيّم شغل الشركة</div>
        <p class="small muted" style="margin:0 0 8px">متاح للعملاء اللي طلبهم خلص مع الشركة دي — تقييم واحد لكل طلب، وتقدر تعدّله.</p>
        <div class="rate-pick" id="rateStars">${[5, 4, 3, 2, 1].map((n) => `<button type="button" data-stars="${n}">${UI.arNum(n)} ★</button>`).join('')}</div>
        <textarea id="rateNote" rows="2" maxlength="500" placeholder="ملاحظة قصيرة (اختياري)"></textarea>
        <button class="btn btn--brass btn--sm" type="submit">احفظ التقييم</button>
        <span class="small muted" id="rateMsg"></span>
      </form>` : '';
    card.innerHTML = `<div class="panel-h"><b style="font-family:var(--font-head)">تقييم العملاء</b><span class="chip">${UI.arNum(company.ratingCount || 0)} تقييم</span></div><div class="panel-b">${avg}${list}${form}</div>`;
    if (!eligible) return;
    let picked = 0;
    const pick = el('rateStars');
    pick.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      picked = Number(b.dataset.stars);
      [...pick.children].forEach((x) => x.classList.toggle('on', Number(x.dataset.stars) <= picked));
    };
    el('rateForm').onsubmit = async (e) => {
      e.preventDefault();
      const msg = el('rateMsg');
      if (!picked) { msg.textContent = 'اختار عدد النجوم الأول'; return; }
      try {
        const out = await API.post('/api/ratings', { requestId: eligible, stars: picked, note: el('rateNote').value });
        company = out.company || company;
        reviews = out.reviews || reviews;
        render();
        renderRatings(eligible);
        el('rateMsg').textContent = 'تم — شكرًا لتقييمك.';
      } catch (err) { msg.textContent = err.message; }
    };
  }

  async function findEligible() {
    const me = await API.me();
    if (!me.user || me.user.role !== 'customer') return null;
    try {
      const out = await API.get('/api/requests');
      const hit = (out.requests || []).find((r) => r.status === 'closed' &&
        (r.quotes || []).some((q) => q.status === 'accepted' && (q.companyId === company.id || q.company_id === company.id)));
      return hit ? hit.id : null;
    } catch (e) { return null; }
  }

  render();
  findEligible().then((id) => renderRatings(id)).catch(() => renderRatings(null));
})();
