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

  /* Arabic-Indic digits, matching the rest of the interface */
  function arNum(n) {
    return String(n).replace(/[0-9]/g, (c) => '٠١٢٣٤٥٦٧٨٩'[Number(c)]);
  }

  /* a rating average with the Arabic decimal separator, so RTL bidi keeps the digits in order */
  function ratingNum(avg) {
    const n = Number(avg);
    if (!Number.isFinite(n)) return '';
    if (Number.isInteger(n)) return arNum(n);
    /* LRI/PDI: keep the digits in reading order inside right-to-left text */
    return '\u2066' + arNum(n.toFixed(1)).replace('.', '\u066B') + '\u2069';
  }

  /* remaining time reads better than the bare state: «تنتهي خلال ٤٥ يوم» */
  function remaining(days) {
    if (days == null || Number.isNaN(days)) return '';
    const d = Math.abs(Math.round(days));
    if (d === 1) return 'يوم واحد';
    if (d === 2) return 'يومين';
    if (d <= 10) return arNum(d) + ' أيام';
    return arNum(d) + ' يوم';
  }

  function statusText(status) {
    if (!status) return '';
    if (status.code === 'expiring' && status.days != null) return 'تنتهي خلال ' + remaining(status.days);
    if (status.code === 'expired' && status.days != null) return 'منتهية من ' + remaining(status.days);
    if (status.code === 'valid' && status.days != null && status.days <= 90) return 'سارية — باقي ' + remaining(status.days);
    return status.ar;
  }

  /* «أقرب ترخيص ينتهي بعد ٥٢ يوم» — printed beside the company badge so the
     remaining time is visible even when every licence is still valid */
  function nearestText(badge) {
    const n = badge && badge.nearest;
    if (!n || n.days == null) return '';
    if (n.days < 0) return 'أقرب ترخيص منتهي من ' + remaining(n.days);
    return 'أقرب ترخيص ينتهي ' + (n.expires ? arNum(fmtDate(n.expires)) + ' — ' : '') + 'باقي ' + remaining(n.days);
  }

  function nearestLine(badge, cls = 'tiny muted') {
    const text = nearestText(badge);
    return text ? `<div class="${cls}" style="margin-top:6px">${esc(text)}</div>` : '';
  }

  function badge(status, extra = '') {
    const tone = toneOf(status);
    return `<span class="badge badge--${tone}${extra}" title="${esc(status && status.ar)}"><span class="dot"></span>${esc(statusText(status))}</span>`;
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

  return { esc, fmtDate, money, initials, typesLabel, toneOf, badge, statusText, remaining, arNum, ratingNum, nearestText, nearestLine, toast, ACTIVITY };
})();
