/* ============================================================
   JOWDA — company-document verification engine (client side)
   Decode a QR from a photo / camera → parse payload → expiry → status
   ============================================================ */
window.JOWDA = window.JOWDA || {};
(function () {
  const AR_DIGITS = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9',
                      '۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9' };

  function toLatinDigits(s) {
    return String(s).replace(/[٠-٩۰-۹]/g, c => AR_DIGITS[c] || c);
  }

  /* ---------- decoding ---------- */
  function decodeImage(img) {
    const canvas = document.createElement('canvas');
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const res = window.jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (res && res.data) return { text: res.data, width: w, height: h };
    // second pass: upscale small crops, which is what phone photos of a small QR need
    const scale = Math.min(3, Math.max(1, 1400 / Math.max(w, h)));
    if (scale > 1.2) {
      const c2 = document.createElement('canvas');
      c2.width = Math.round(w * scale); c2.height = Math.round(h * scale);
      const x2 = c2.getContext('2d', { willReadFrequently: true });
      x2.imageSmoothingEnabled = true;
      x2.drawImage(img, 0, 0, c2.width, c2.height);
      const d2 = x2.getImageData(0, 0, c2.width, c2.height);
      const r2 = window.jsQR(d2.data, c2.width, c2.height, { inversionAttempts: 'attemptBoth' });
      if (r2 && r2.data) return { text: r2.data, width: c2.width, height: c2.height };
    }
    return null;
  }


  function decodeFrame(video) {
    if (!video || !video.videoWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const res = window.jsQR(d.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
    return res && res.data ? { text: res.data, width: canvas.width, height: canvas.height } : null;
  }

  function decodeFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try { resolve(decodeImage(img)); } finally { URL.revokeObjectURL(url); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image-load-failed')); };
      img.src = url;
    });
  }

  /* ---------- payload parsing ---------- */
  const REGISTRY_HOSTS = [
    'mc.gov.sa', 'business.sa', 'baladi.sa', 'momah.gov.sa', 'moi.gov.sa',
    'saber.sa', 'etimad.sa', 'sadad.sa', 'nitaqat.com', 'qiwa.sa', 'hrsd.gov.sa'
  ];

  const KEYS = {
    no:       ['no','lic','license','license_no','licence','licenseno','license_number','رقم الرخصة','رقم الترخيص','رقم الوثيقة'],
    cr:       ['cr','crn','commercial_registration','commercial_registration_no','سجل','السجل التجاري','رقم السجل التجاري'],
    company:  ['company','name','org','entity','اسم الشركة','المنشأة','اسم المنشأة'],
    issuer:   ['issuer','authority','by','issued_by','الجهة','الجهة المصدرة','جهة الإصدار','مصدر'],
    issued:   ['issued','issue','issue_date','issued_at','date_issued','تاريخ الإصدار','تاريخ الاصدار'],
    expires:  ['exp','expiry','expires','expire','exp_date','expiry_date','valid_until','valid_to','expiration','تاريخ الانتهاء','تاريخ انتهاء','ينتهي','تنتهي في','نهاية الصلاحية'],
    type:     ['type','license_type','kind','category','النوع','نوع الرخصة','نوع الترخيص']
  };

  function pick(obj, names) {
    const keys = Object.keys(obj);
    for (const n of names) {
      const hit = keys.find(k => k.toLowerCase().trim() === n);
      if (hit && obj[hit] != null && String(obj[hit]).trim() !== '') return String(obj[hit]).trim();
    }
    for (const n of names) {
      const hit = keys.find(k => k.toLowerCase().includes(n));
      if (hit && obj[hit] != null && String(obj[hit]).trim() !== '') return String(obj[hit]).trim();
    }
    return null;
  }

  const DATE_PATTERNS = [
    /(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/,   // 2027-04-01
    /(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/    // 01/04/2027
  ];

  function parseDate(raw) {
    if (!raw) return null;
    const s = toLatinDigits(raw);
    const hijri = /\b1[3-5]\d{2}\b/.test(s) && !/\b20\d{2}\b/.test(s);
    let m = s.match(DATE_PATTERNS[0]);
    if (m) {
      const y = +m[1], mo = +m[2], d = +m[3];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return { iso: `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`, hijri, raw: raw.trim() };
      }
    }
    m = s.match(DATE_PATTERNS[1]);
    if (m) {
      const d = +m[1], mo = +m[2], y = +m[3];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return { iso: `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`, hijri, raw: raw.trim() };
      }
    }
    return { iso: null, hijri, raw: raw.trim() };
  }

  function typeFromText(t) {
    if (!t) return null;
    const s = toLatinDigits(t).toLowerCase();
    if (/maintenance|صيانة|تشغيل/.test(s)) return 'maintenance';
    if (/install|تركيب/.test(s)) return 'installation';
    return null;
  }

  function kindFromText(t) {
    if (!t) return null;
    const s = toLatinDigits(t).toLowerCase();
    if (/سجل|commercial|^cr$|\bcr\b/.test(s)) return 'cr';
    if (/بلدية|baladi|municipal/.test(s)) return 'baladi';
    if (/صناعي|industrial/.test(s)) return 'industrial';
    if (/سلامة|safety|civil def|دفاع مدني/.test(s)) return 'safety';
    return null;
  }

  function parse(text) {
    const raw = String(text || '').trim();
    const out = { format: 'unknown', raw, fields: {}, dates: {}, warnings: [], external: null };
    if (!raw) return out;

    // 1) JSON payload
    if (/^[\{\[]/.test(raw)) {
      try {
        const o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          out.format = 'json';
          out.fields = {
            no: pick(o, KEYS.no),
            cr: pick(o, KEYS.cr),
            company: pick(o, KEYS.company),
            issuer: pick(o, KEYS.issuer),
            type: pick(o, KEYS.type)
          };
          const ex = pick(o, KEYS.expires), is = pick(o, KEYS.issued);
          if (ex) out.dates.expiry = parseDate(ex);
          if (is) out.dates.issued = parseDate(is);
          if (o.registry || o.url) out.external = String(o.registry || o.url);
          return out;
        }
      } catch (e) { /* fall through */ }
    }

    // 2) URL payload (most Saudi government document QRs are a verification link)
    let url = null;
    try { if (/^https?:\/\//i.test(raw)) url = new URL(raw); } catch (e) { url = null; }
    if (url) {
      out.external = url.href;
      out.fields.host = url.hostname.replace(/^www\./, '');
      const params = {};
      url.searchParams.forEach((v, k) => { params[k] = v; });
      out.fields.no = pick(params, KEYS.no);
      out.fields.cr = pick(params, KEYS.cr);
      out.fields.company = pick(params, KEYS.company);
      out.fields.issuer = pick(params, KEYS.issuer);
      out.fields.type = pick(params, KEYS.type);
      const ex = pick(params, KEYS.expires), is = pick(params, KEYS.issued);
      if (ex) out.dates.expiry = parseDate(ex);
      if (is) out.dates.issued = parseDate(is);
      const known = REGISTRY_HOSTS.some(h => out.fields.host === h || out.fields.host.endsWith('.' + h));
      out.format = known ? 'registry-link' : 'url';
      if (known && !out.dates.expiry) {
        out.warnings.push('registry');
      }
      return out;
    }

    // 3) key: value / key=value lines (the shape printed on many licence cards)
    const lines = raw.split(/\r?\n|[;|]/).map(l => l.trim()).filter(Boolean);
    const obj = {};
    let matched = 0;
    for (const line of lines) {
      const m = line.match(/^([^:=]{2,40})[:=]\s*(.+)$/);
      if (m) { obj[m[1].trim()] = m[2].trim(); matched++; }
    }
    if (matched >= 2) {
      out.format = 'keyvalue';
      out.fields = {
        no: pick(obj, KEYS.no),
        cr: pick(obj, KEYS.cr),
        company: pick(obj, KEYS.company),
        issuer: pick(obj, KEYS.issuer),
        type: pick(obj, KEYS.type)
      };
      const ex = pick(obj, KEYS.expires), is = pick(obj, KEYS.issued);
      if (ex) out.dates.expiry = parseDate(ex);
      if (is) out.dates.issued = parseDate(is);
      if (out.dates.expiry || out.fields.no) return out;
    }

    // 4) free text with a date in it
    const anyDate = parseDate(raw);
    if (anyDate) { out.dates.expiry = anyDate; out.format = 'text'; }
    const latin = toLatinDigits(raw);
    const noMatch = latin.match(/(?:رقم\s*(?:الرخصة|الترخيص)|license\s*(?:no|number)?)[^\p{L}\d]{0,6}([A-Za-z]{0,4}[-\s]?\d{2,14})/iu)
                 || latin.match(/\b((?:BL|IND|CD|CR|MC)[-\s]?\d{2,12})\b/i);
    if (noMatch) out.fields.no = noMatch[1].replace(/\s/g, '');
    const issuerHit = ['وزارة التجارة','وزارة الشؤون البلدية','وزارة الداخلية','الدفاع المدني','وزارة الموارد البشرية']
      .find(x => raw.includes(x));
    if (issuerHit) out.fields.issuer = issuerHit;
    return out;
  }

  /* ---------- status ---------- */
  const DAY = 86400000;
  function evaluate(parsed, now) {
    now = now || new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const ex = parsed.dates && parsed.dates.expiry;
    if (parsed.format === 'registry-link' || parsed.warnings.includes('registry')) {
      return { code: 'registry', ar: 'يحتاج استعلام من السجل الرسمي', tone: 'unknown', days: null };
    }
    if (!ex || !ex.iso) {
      return { code: 'unreadable', ar: 'لا يوجد تاريخ انتهاء في رمز الوثيقة', tone: 'unknown', days: null };
    }
    if (ex.hijri) {
      return { code: 'hijri', ar: 'تاريخ هجري — يحتاج تأكيد يدوي', tone: 'unknown', days: null, date: ex };
    }
    const end = new Date(ex.iso + 'T23:59:59');
    const days = Math.round((end - today) / DAY);
    if (days < 0) return { code: 'expired', ar: 'منتهية', tone: 'bad', days, date: ex };
    if (days <= 30) return { code: 'expiring', ar: 'تنتهي قريبًا', tone: 'warn', days, date: ex };
    return { code: 'valid', ar: 'سارية', tone: 'ok', days, date: ex };
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    const months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
    return `${+d} ${months[+m - 1]} ${y}`;
  }

  window.JOWDA.qr = { decodeImage, decodeFile, decodeFrame, parse, evaluate, fmtDate, toLatinDigits, typeFromText, kindFromText };
})();
