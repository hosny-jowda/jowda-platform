/* JOWDA — shared formatting helpers (no data, no storage: the API owns state) */
window.UI = (function () {
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const ACTIVITY = { installation: 'تركيب', maintenance: 'صيانة' };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  function fmtDate(iso) {
    if (!iso) return '—';
    const [y, m, d] = String(iso).slice(0, 10).split('-');
    if (!y || !m || !d) return String(iso);
    return `${+d} ${MONTHS[+m - 1] || m} ${y}`;
  }

  function money(n) {
    if (n == null || n === '') return '—';
    return Number(n).toLocaleString('en-US') + ' ريال';
  }

  function initials(name) {
    const words = String(name || '').replace(/^(شركة|مؤسسة)\s+/, '').split(/\s+/);
    const first = words.find((x) => x && !/^(ال|لل)/.test(x)) || words[0] || '';
    return (first.replace(/^(ال|لل)/, '').charAt(0) || String(name || '?').charAt(0));
  }

  function typesLabel(types) {
    return (types || []).map((t) => ACTIVITY[t] || t).join(' و ');
  }

  const toneOf = (status) => {
    if (!status) return 'unknown';
    if (status.tone) return status.tone;
    const code = status.code;
    if (code === 'valid') return 'ok';
    if (code === 'expiring' || code === 'pending') return 'warn';
    if (code === 'rejected' || code === 'expired' || code === 'missing') return 'bad';
    return 'unknown';
  };

  function badge(status, extra = '') {
    const tone = toneOf(status);
    return `<span class="badge badge--${tone}${extra}"><span class="dot"></span>${esc(status && status.ar)}</span>`;
  }

  function toast(msg, tone = 'ok') {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.dataset.tone = tone;
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('on'), 3200);
  }

  return { esc, fmtDate, money, initials, typesLabel, toneOf, badge, toast, ACTIVITY };
})();
