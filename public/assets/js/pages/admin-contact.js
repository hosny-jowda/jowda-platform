/* JOWDA — admin: messages sent from the public contact form */
(async function () {
  const box = document.getElementById('contactList');
  if (!box) return;
  try {
    await API.boot({ roles: ['admin'] });
    const { messages } = await API.get('/api/admin/contact');
    box.innerHTML = messages.length ? messages.map((m) =>
      `<div style="padding:14px 0;border-bottom:1px solid var(--line)">
        <div class="row between" style="gap:12px;flex-wrap:wrap">
          <b style="font-family:var(--font-head);font-size:14.5px">${UI.esc(m.name)}${m.subject ? ' — ' + UI.esc(m.subject) : ''}</b>
          <span class="tiny muted">${UI.esc(m.createdAt.slice(0, 16).replace('T', ' '))}</span>
        </div>
        <div class="tiny muted" style="margin-top:4px">${UI.esc([m.phone, m.email].filter(Boolean).join(' · '))}</div>
        <p class="small" style="margin-top:8px;line-height:1.9">${UI.esc(m.body)}</p>
      </div>`).join('') : '<div class="tiny muted">مفيش رسائل لحد دلوقتي.</div>';
  } catch (e) {
    box.innerHTML = `<div class="tiny muted">${UI.esc(e.message)}</div>`;
  }
})();
