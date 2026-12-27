/* JOWDA — marketing home: sections, requirements and company counts come from the API */
(async function () {
  let categories = [];
  let companies = [];
  try {
    const [cats, comps] = await Promise.all([API.get('/api/categories'), API.get('/api/companies')]);
    categories = cats.categories;
    companies = comps.companies;
  } catch (e) {
    document.getElementById('catCards').innerHTML = `<div class="card empty">${UI.esc(e.message)}</div>`;
    return;
  }

  const counts = {};
  companies.forEach((c) => { counts[c.category] = (counts[c.category] || 0) + 1; });
  const ico = (n) => n.replace(/^ال/, '').charAt(0);
  /* one drawing per section; a section added later falls back to the plain card */
  const art = (id) => `assets/img/sections/${encodeURIComponent(id)}.svg`;
  const hasArt = new Set(['elevators', 'ac', 'kitchens', 'doors']);

  /* the flow he set: register first, then the sections, then the request.
     A visitor without an account is sent to registration with the section kept. */
  const me = await API.me();
  const sectionHref = (id) => (me.user && me.user.role !== 'company'
    ? 'map.html?cat=' + encodeURIComponent(id)
    : 'login.html?next=' + encodeURIComponent('map.html?cat=' + id) + (me.user ? '' : '#customer'));

  /* صورة حقيقية لكل قسم من الأقسام الأربعة؛ أي قسم جديد يتضاف بعدين يظهر بكارت نصي */
  const sectionPhoto = { elevators: 'elevator', ac: 'ac', kitchens: 'kitchen', doors: 'doors' };
  document.getElementById('catCards').innerHTML = categories.map((c) => {
    const ph = sectionPhoto[c.id];
    return `<a class="cat-card cat-card--${encodeURIComponent(c.id)}" href="${sectionHref(c.id)}">
      ${ph ? `<div class="cat-photo" style="background-image:url('assets/img/photos/${ph}-800.jpg')"><span class="cat-photo__tint"></span></div>` : ''}
      <div class="cat-body">
        <h3>${UI.esc(c.ar)}</h3>
        <p>${UI.esc(c.blurb || 'شركات مرخّصة في القسم ده')}</p>
        <div class="meta"><span>${counts[c.id] || 0} شركات مسجّلة</span><span>${c.builtin ? 'قسم متاح' : 'قسم مضاف'}</span></div>
      </div>
    </a>`;
  }).join('');

  /* the hero used to feature one company, which read as if the platform were for
     elevators only: it now offers the four sections and lets the visitor pick */
  const heroBox = document.getElementById('heroSections');
  if (heroBox) {
    heroBox.innerHTML = categories.map((c) =>
      `<a class="hero-section" href="${sectionHref(c.id)}">
        <span class="hero-section__ico">${UI.esc(ico(c.ar))}</span>
        <span class="hero-section__nm">${UI.esc(c.ar)}</span>
        <span class="hero-section__cnt">${UI.arNum(counts[c.id] || 0)} شركات</span>
        <span class="hero-section__go">←</span>
      </a>`).join('');
  }

  document.getElementById('reqCards').innerHTML = categories.map((c) => {
    const set = c.requirements || {};
    const types = (c.types || ['installation']).map((t) => (t === 'installation' ? 'تركيب' : 'صيانة'));
    const lic = (set.installation || set.maintenance || []).map((r) =>
      `<li><span class="tick">✓</span>${UI.esc(r.ar.replace(' — تركيب', ''))}</li>`).join('');
    return `<div class="type-card">
      <div class="row between"><h3>${UI.esc(c.ar)}</h3><span class="chip">${UI.esc(types.join(' و '))}</span></div>
      <ul>${lic}</ul>
      <div class="tiny muted" style="margin-top:10px">${(set.installation || []).length} تراخيص مطلوبة لكل شركة في القسم ده</div>
    </div>`;
  }).join('');

  try { await API.boot({}); } catch (e) { /* public page */ }
})();
