/* JOWDA — company dashboard: licences, QR scan → submit for approval, request inbox, quotes */
(async function () {
  const el = (id) => document.getElementById(id);
  const state = { me: null, company: null, inbox: [], reqType: 'installation', lastThumb: null };

  const boot = await API.boot({ roles: ['company'] });
  state.me = boot;

  async function load() {
    const [co, inbox] = await Promise.all([API.get('/api/company'), API.get('/api/company/requests')]);
    state.company = co.company;
    state.inbox = inbox.requests;
    state.eligible = inbox.eligible;
    if (!state.company.types.includes(state.reqType)) state.reqType = state.company.types[0] || 'installation';
  }

  /* ---------- header ---------- */
  function renderHead() {
    const c = state.company;
    el('coLogo').textContent = UI.initials(c.name);
    el('coLogo').className = 'co-logo' + (c.badge.code === 'ok' ? '' : ' co-logo--off');
    el('coName').textContent = c.name;
    el('coMeta').textContent = `قسم ${c.categoryName} · الرقم الموحد ${c.cr || '—'} · ${c.district}، الرياض · ${UI.typesLabel(c.types)}` +
      (c.vat ? ` · الرقم الضريبي ${c.vat}` : '') + (c.shortAddress ? ` · العنوان المختصر ${c.shortAddress}` : '');
    const badge = el('coBadge');
    badge.className = 'badge badge--' + (c.badge.tone === 'ok' ? 'ok' : c.badge.tone === 'warn' ? 'warn' : 'bad');
    badge.innerHTML = '<span class="dot"></span>' + UI.esc(c.badge.ar);
    const link = el('profileLink');
    if (link) link.href = 'profile.html?c=' + encodeURIComponent(c.id);
    const last = el('lastCheck');
    if (last) {
      const reviewed = c.licences.filter((l) => l.reviewedAt).map((l) => l.reviewedAt).sort().pop();
      last.textContent = reviewed ? 'آخر اعتماد ' + UI.fmtDate(reviewed) : 'لسه مفيش مستندات معتمدة';
    }
  }

  /* ---------- licences table + summary ---------- */
  function renderTable() {
    const lics = state.company.licences;
    const pending = lics.filter((l) => l.review === 'pending').length;
    el('licCount').textContent = lics.length + ' تراخيص' + (pending ? ' · ' + pending + ' بانتظار الاعتماد' : '');
    el('licRows').innerHTML = lics.length ? lics.map((l) => {
      const src = l.review === 'pending' ? 'مستند مرفوع — بانتظار الاعتماد'
        : l.review === 'rejected' ? 'مرفوض — أعد رفعه' + (l.reviewNote ? ': ' + l.reviewNote : '')
          : (l.source === 'qr' ? 'موثّق بمسح QR ومعتمد' : 'مرفوع يدويًا ومعتمد');
      return `<tr>
        <td><b style="font-weight:600">${UI.esc(l.label)}</b><div class="tiny muted">${UI.esc(src)}</div></td>
        <td class="mono tiny">${UI.esc(l.no || '—')}</td>
        <td class="tiny">${UI.esc(l.issuer || '—')}</td>
        <td class="tiny">${UI.fmtDate(l.expires)}</td>
        <td>${UI.badge(l.status)}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="5" class="empty">مافيش تراخيص مرفوعة لسه — ابدأ بمسح أول مستند.</td></tr>';
  }

  function renderSummary() {
    const rows = state.company.licences;
    const n = (code) => rows.filter((l) => l.status.code === code).length;
    const next = rows.filter((l) => ['valid', 'expiring'].includes(l.status.code))
      .sort((a, b) => new Date(a.expires) - new Date(b.expires))[0];
    const tile = (count, label, tone) => `<div style="flex:1;border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:var(--paper)">
      <div style="font-family:var(--font-head);font-size:19px;color:${tone}">${count}</div><div class="tiny muted">${label}</div></div>`;
    el('summary').innerHTML =
      `<div class="row gap8" style="align-items:stretch">
        ${tile(n('valid'), 'سارية ومعتمدة', 'var(--ok)')}
        ${tile(n('expiring'), 'تنتهي خلال ٣٠ يوم', 'var(--warn)')}
        ${tile(n('expired'), 'منتهية', 'var(--bad)')}
        ${tile(rows.filter((l) => l.review === 'pending').length, 'بانتظار الاعتماد', 'var(--ink-70)')}
      </div>
      <div class="small" style="margin-top:12px">${next
        ? 'أقرب ترخيص للانتهاء: <b>' + UI.esc(next.label) + '</b> — ' + UI.fmtDate(next.expires) + ' (باقي ' + UI.remaining(next.status.days) + ')'
        : 'مافيش تراخيص سارية حاليًا.'}</div>
      <div class="tiny muted" style="margin-top:8px">التحقق من رمز QR على المستند، والاعتماد يدوي من الإدارة. الربط بالسجل الرسمي لسه مش مفعّل.</div>`;
  }

  /* ---------- requirements per activity ---------- */
  function renderReqs() {
    const tabs = el('reqTabs');
    tabs.innerHTML = state.company.types.map((t) =>
      `<button class="${t === state.reqType ? 'on' : ''}" data-type="${t}">${t === 'installation' ? 'تركيب' : 'صيانة'}</button>`).join('');
    const comp = state.company.complianceByActivity[state.reqType];
    el('reqBody').innerHTML = comp.rows.map((r) => {
      const ok = ['valid', 'expiring'].includes(r.status.code);
      return `<div class="req-row">
        <div class="row gap12">
          <span class="tick">${ok ? '✓' : '!'}</span>
          <div>
            <div class="small" style="font-weight:600">${UI.esc(r.ar)}</div>
            <div class="tiny muted">${r.licence ? 'رقم ' + UI.esc(r.licence.no || '—') + ' · ينتهي ' + UI.fmtDate(r.licence.expires) : 'لم يُرفع بعد'}</div>
          </div>
        </div>
        ${UI.badge(r.status)}
      </div>`;
    }).join('') + `<div class="notice ${comp.eligible ? 'notice--ok' : 'notice--warn'}" style="margin-top:12px">
      ${comp.eligible ? 'نشاط ' + (state.reqType === 'installation' ? 'التركيب' : 'الصيانة') + ' مستوفي — طلبات العملاء بتوصلك.'
        : 'نشاط ' + (state.reqType === 'installation' ? 'التركيب' : 'الصيانة') + ' مش مستوفي — مفيش طلبات هتوصلك لحد ما التراخيص المطلوبة تتعتمد.'}</div>`;
  }

  /* ---------- request inbox + quotes ---------- */
  function renderInbox() {
    el('inboxCount').textContent = state.inbox.length + ' طلب';
    if (!state.eligible) {
      el('inbox').innerHTML = `<div class="empty">طلبات العملاء بتوصلك بعد ما كل تراخيص نشاطك تتعتمد.
        <div class="tiny muted" style="margin-top:8px">حالتك دلوقتي: ${UI.esc(state.company.badge.ar)}</div>
        ${UI.nearestLine(state.company.badge)}</div>`;
      return;
    }
    if (!state.inbox.length) {
      el('inbox').innerHTML = '<div class="empty">مفيش طلبات وصلك لسه. أول ما عميل ينشر طلب في قسمك هتلاقيه هنا.</div>';
      return;
    }
    el('inbox').innerHTML = state.inbox.map((r) => {
      const quote = r.myQuote;
      return `<div class="q-item" style="margin-bottom:12px">
        <div class="row between" style="align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div>
            <div style="font-family:var(--font-head);font-size:15px;font-weight:600">${UI.esc(r.title)}</div>
            <div class="tiny muted" style="margin-top:3px">${UI.esc(r.ref)} · ${UI.esc(r.categoryName)} · ${r.activity === 'installation' ? 'تركيب' : 'صيانة'} · ${UI.esc(r.district)} · ${UI.fmtDate(r.createdAt)}</div>
          </div>
          ${quote
            ? (quote.status === 'accepted'
              ? `<span class="badge badge--ok"><span class="dot"></span>عرضك اتقبل: ${UI.money(quote.amount)}</span>`
              : quote.status === 'declined'
                ? `<span class="badge badge--bad"><span class="dot"></span>العرض مرفوض: ${UI.money(quote.amount)}</span>`
                : `<span class="badge badge--warn"><span class="dot"></span>عرضك مرسل: ${UI.money(quote.amount)}</span>`)
            : '<span class="badge badge--warn"><span class="dot"></span>محتاج عرض</span>'}
        </div>
        ${r.customer ? `<div class="tiny" style="margin-top:8px">العميل: ${UI.esc(r.customer.name)} · <a class="mono" style="color:var(--brass)" href="tel:${UI.esc(r.customer.phone || '')}">${UI.esc(r.customer.phone || '—')}</a></div>` : ''}
        ${quote ? `<div class="tiny muted" style="margin-top:6px">${UI.esc(quote.note || '')}</div>` : `
        <div class="row gap8" style="margin-top:10px;flex-wrap:wrap">
          <input class="input" data-amount="${r.id}" type="number" min="1" step="1" placeholder="سعرك (ريال)" style="max-width:170px">
          <input class="input" data-note="${r.id}" type="text" placeholder="تفاصيل العرض (اختياري)" style="flex:1;min-width:180px">
          <button class="btn btn--sm btn--brass" data-send="${r.id}">ابعت عرض</button>
        </div>`}
      </div>`;
    }).join('');

    el('inbox').querySelectorAll('[data-send]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.send;
        const amount = Number(el('inbox').querySelector(`[data-amount="${id}"]`).value);
        const note = el('inbox').querySelector(`[data-note="${id}"]`).value;
        if (!amount || amount <= 0) { UI.toast('اكتب سعر صحيح', 'bad'); return; }
        btn.disabled = true;
        try {
          await API.post(`/api/company/requests/${id}/quote`, { amount, note });
          UI.toast('اتبعت العرض للعميل');
          await load();
          renderAll();
        } catch (e) {
          UI.toast(e.message, 'bad');
          btn.disabled = false;
        }
      };
    });
  }

  function renderAll() {
    renderHead();
    renderTable();
    renderSummary();
    renderReqs();
    renderInbox();
  }

  /* ---------- scanning ---------- */
  const makeThumb = (blob) => new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 520 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });

  const SAMPLES = [
    ['doc-baladi.png', 'رخصة بلدية — سارية'],
    ['doc-industrial.png', 'أمن صناعي — تنتهي قريبًا'],
    ['doc-safety.png', 'سلامة — منتهية'],
    ['doc-keyvalue.png', 'بيانات نصية — سارية'],
    ['doc-registry.png', 'سجل تجاري — رابط رسمي'],
    ['doc-hijri.png', 'تاريخ هجري — تأكيد يدوي'],
    ['doc-c6-safety.png', 'سلامة — بانتظار الاعتماد'],
  ];

  function allowedKinds() {
    const out = [];
    Object.values(state.company.requirements || {}).forEach((list) => list.forEach((r) => {
      if (!out.find((x) => x.key === r.key)) out.push(r);
    }));
    return out;
  }

  function showResult(result) {
    const out = el('scanOut');
    if (result.error === 'no-qr') {
      out.innerHTML = '<div class="warnbox warnbox--unknown">ما لقيتش رمز QR واضح في الصورة. جرّب صورة أقرب أو بضوء أحسن.</div>';
      return;
    }
    const { parsed, ev } = result;
    const tone = ev.tone === 'ok' ? 'ok' : ev.tone === 'warn' ? 'warn' : ev.tone === 'bad' ? 'bad' : 'unknown';
    const kinds = allowedKinds();
    const detected = kinds.find((k) => k.key === result.kind);
    const remaining = ev.days == null ? '' : ev.days < 0 ? `متأخر ${Math.abs(ev.days)} يوم` : `متبقي ${ev.days} يوم`;
    const warnings = [];
    if (ev.code === 'registry') warnings.push('الرمز بيوصّل لصفحة تحقق رسمية، مش فيه تاريخ انتهاء. لازم استعلام من السجل الرسمي قبل الاعتماد.');
    if (ev.code === 'hijri') warnings.push('التاريخ في الرمز هجري. المنصة ما بتحوّلش الهجري تلقائيًا عشان ما تخطئش في تاريخ حكم على ترخيص — يحتاج تأكيد يدوي.');
    if (ev.code === 'unreadable') warnings.push('الرمز مقروء لكن مافيش فيه تاريخ انتهاء. ارفع الوثيقة الأصلية أو أدخل التاريخ يدويًا.');
    if (parsed.format === 'url' && ev.code !== 'registry') warnings.push('الرمز بيوصّل لموقع خارجي (' + (parsed.fields.host || '') + '). المنصة ما بتفتحش الروابط دي تلقائيًا.');

    out.innerHTML = `
      <div class="result">
        <div class="result-h">
          <div class="row gap8">
            <span class="badge badge--${tone}"><span class="dot"></span>${UI.esc(ev.ar)}</span>
            <span class="tiny muted">${UI.esc(remaining)}</span>
          </div>
          <span class="tiny muted">${parsed.format === 'json' ? 'بيانات منظمة' : parsed.format === 'keyvalue' ? 'بيانات نصية' : parsed.format === 'registry-link' ? 'رابط رسمي' : 'نص'}</span>
        </div>
        <div class="result-b">
          <div class="kv">
            <div><div class="k">رقم الرخصة</div><div class="v mono">${UI.esc(parsed.fields.no || '—')}</div></div>
            <div><div class="k">الجهة المُصدِرة</div><div class="v">${UI.esc(parsed.fields.issuer || '—')}</div></div>
            <div><div class="k">الرقم الموحد</div><div class="v mono">${UI.esc(parsed.fields.cr || '—')}</div></div>
            <div><div class="k">تاريخ الإصدار</div><div class="v">${parsed.dates.issued && parsed.dates.issued.iso ? UI.fmtDate(parsed.dates.issued.iso) : '—'}</div></div>
            <div><div class="k">تاريخ الانتهاء</div><div class="v">${ev.date && ev.date.iso ? UI.fmtDate(ev.date.iso) : '—'}</div></div>
          </div>
          <div class="field" style="margin-top:12px">
            <label for="kindPick">نوع المستند</label>
            <select class="input" id="kindPick">
              ${kinds.map((k) => `<option value="${k.key}" ${detected && detected.key === k.key ? 'selected' : ''}>${UI.esc(k.ar)}</option>`).join('')}
            </select>
          </div>
          ${warnings.map((w) => `<div class="warnbox warnbox--unknown">${UI.esc(w)}</div>`).join('')}
          <div class="warnbox warnbox--unknown" style="background:rgba(16,26,43,.05);border-color:var(--line);color:var(--ink-70)">المستند بعد الإرسال بيدخل قائمة الاعتماد، والحالة بتتغير في ملف الشركة بعد موافقة الإدارة.</div>
          <div class="row gap8" style="margin-top:14px">
            <button class="btn btn--sm" id="addLic">أرسل للاعتماد</button>
            <button class="btn btn--sm btn--ghost" id="rescan">مسح مستند تاني</button>
          </div>
          <div class="form-err" id="scanErr"></div>
        </div>
      </div>`;

    el('addLic').onclick = async () => {
      const btn = el('addLic');
      btn.disabled = true;
      el('scanErr').textContent = '';
      try {
        await API.post('/api/company/licences', {
          kind: el('kindPick').value,
          no: parsed.fields.no || null,
          issuer: parsed.fields.issuer || null,
          issued: parsed.dates.issued && parsed.dates.issued.iso || null,
          expires: ev.date && ev.date.iso || null,
          source: 'qr',
          payload: result.text || null,
          flags: { hijri: ev.code === 'hijri', registry: ev.code === 'registry' },
          docThumb: state.lastThumb || null,
        });
        UI.toast('المستند اتسجل وبانتظار اعتماد الإدارة');
        el('scanOut').innerHTML = '';
        el('fileInput').value = '';
        await load();
        renderAll();
      } catch (e) {
        el('scanErr').textContent = e.message;
        btn.disabled = false;
      }
    };
    el('rescan').onclick = () => { el('scanOut').innerHTML = ''; el('fileInput').value = ''; };
  }

  el('samples').innerHTML = SAMPLES.map(([file, label]) =>
    `<div class="sample" data-img="demo/${file}"><img src="demo/${file}" alt=""><span>${label}</span></div>`).join('');

  el('fileInput').addEventListener('change', (e) => {
    const file = e.target.files[0]; if (!file) return;
    state.lastThumb = null;
    el('scanOut').innerHTML = '<div class="tiny muted" style="margin-top:12px">جاري قراءة الرمز…</div>';
    makeThumb(file).then((t) => { state.lastThumb = t; });
    JOWDA.scan.readFile(file).then(showResult).catch(() => showResult({ error: 'no-qr' }));
  });

  el('samples').addEventListener('click', (e) => {
    const s = e.target.closest('.sample'); if (!s) return;
    state.lastThumb = null;
    fetch(s.dataset.img).then((r) => r.blob()).then((b) => {
      makeThumb(b).then((t) => { state.lastThumb = t; });
      return JOWDA.scan.readFile(new File([b], 'doc.png', { type: 'image/png' }));
    }).then(showResult).catch(() => showResult({ error: 'no-qr' }));
  });

  let stopCam = null;
  el('camBtn').onclick = () => {
    if (stopCam) { stopCam(); stopCam = null; el('camBtn').textContent = 'تشغيل الكاميرا'; el('camPlaceholder').style.display = ''; return; }
    el('camPlaceholder').style.display = 'none';
    stopCam = JOWDA.scan.startCamera(el('video'), (r) => {
      stopCam = null;
      el('camBtn').textContent = 'تشغيل الكاميرا';
      showResult(r);
    }, () => {
      el('camPlaceholder').style.display = '';
      el('camPlaceholder').textContent = 'الكاميرا غير متاحة على الجهاز ده — استخدم صورة المستند.';
    });
    el('camBtn').textContent = 'إيقاف الكاميرا';
  };

  el('pasteBtn').onclick = () => {
    const value = el('pasteArea').value.trim();
    if (!value) return;
    state.lastThumb = null;
    showResult(JOWDA.scan.analyze(value));
  };

  el('scanTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('#scanTabs button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    ['upload', 'camera', 'paste'].forEach((m) => { el('mode-' + m).hidden = (m !== b.dataset.mode); });
  });

  el('reqTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.reqType = b.dataset.type;
    renderReqs();
  });

  /* ---------- start ---------- */
  try {
    await load();
  } catch (e) {
    document.querySelector('main').innerHTML = `<div class="card empty">${UI.esc(e.message)}</div>`;
    return;
  }
  renderAll();

  const main = document.querySelector('main.wrap');
  const holder = document.createElement('div');
  holder.innerHTML = API.verifyBanner(state.me);
  if (holder.firstElementChild) {
    main.insertBefore(holder.firstElementChild, main.firstElementChild);
    API.wireVerifyBanner(state.me);
  }
})();
