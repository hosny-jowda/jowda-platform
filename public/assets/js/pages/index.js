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

  /* the flow he set: register first, then the sections, then the request.
     A visitor without an account is sent to registration with the section kept. */
  const me = await API.me();
  const sectionHref = (id) => (me.user && me.user.role !== 'company'
    ? 'map.html?cat=' + encodeURIComponent(id)
    : 'login.html?next=' + encodeURIComponent('map.html?cat=' + id) + (me.user ? '' : '#customer'));

  document.getElementById('catCards').innerHTML = categories.map((c) =>
    `<a class="cat-card" href="${sectionHref(c.id)}">
      <div class="ico">${UI.esc(ico(c.ar))}</div>
      <h3>${UI.esc(c.ar)}</h3>
      <p>${UI.esc(c.blurb || 'شركات مرخّصة في القسم ده')}</p>
      <div class="meta"><span>${counts[c.id] || 0} شركات مسجّلة</span><span>${c.builtin ? 'قسم متاح' : 'قسم مضاف'}</span></div>
    </a>`).join('');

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
