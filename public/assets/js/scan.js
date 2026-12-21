/* JOWDA — scanning glue: file → QR text → parsed payload → status */
window.JOWDA = window.JOWDA || {};
(function () {
  const J = window.JOWDA;


  /* Which licence is this? Read the number prefix first (BL-, IND-, CD-),
     then the issuer, then any wording in the payload. */
  function inferKind(f) {
    const no = (f.no || '').toUpperCase();
    const issuer = f.issuer || '';
    const type = f.type || '';
    if (/^BL[-\s]/.test(no)) return 'baladi';
    if (/^IND[-\s]/.test(no)) return 'industrial';
    if (/^CD[-\s]/.test(no)) return 'safety';
    if (/^\d{10}$/.test(no)) return 'cr';
    if (/البلدية|بلدي|municipal/i.test(issuer)) return 'baladi';
    if (/الأمن الصناعي|الداخلية|industrial/i.test(issuer)) return 'industrial';
    if (/الدفاع المدني|سلامة|safety|civil def/i.test(issuer)) return 'safety';
    if (/التجارة|commercial/i.test(issuer)) return 'cr';
    return J.qr.kindFromText([no, issuer, type].filter(Boolean).join(' '));
  }

  function analyze(text, now) {
    const parsed = J.qr.parse(text);
    const ev = J.qr.evaluate(parsed, now || new Date());
    const type = parsed.fields.type ? J.qr.typeFromText(parsed.fields.type) : null;
    let kind = inferKind(parsed.fields) || J.qr.kindFromText([parsed.fields.no, parsed.fields.issuer, parsed.fields.type, parsed.raw].filter(Boolean).join(' '));
    if (!kind && parsed.format === 'registry-link') {
      const host = parsed.fields.host || '';
      if (/mc\.gov\.sa|business\.sa/.test(host)) { kind = 'cr'; parsed.fields.issuer = parsed.fields.issuer || 'وزارة التجارة'; }
      else if (/baladi\.sa/.test(host)) { kind = 'baladi'; parsed.fields.issuer = parsed.fields.issuer || 'وزارة الشؤون البلدية'; }
      else if (/moi\.gov\.sa/.test(host)) { kind = 'industrial'; parsed.fields.issuer = parsed.fields.issuer || 'وزارة الداخلية'; }
    }
    return { parsed, ev, type, kind, text };
  }

  function readFile(file) {
    return J.qr.decodeFile(file).then(res => {
      if (!res) return { error: 'no-qr' };
      return analyze(res.text);
    });
  }

  function startCamera(video, onHit, onError) {
    let stream = null, raf = null, stopped = false;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then(s => {
        stream = s;
        video.srcObject = s;
        video.setAttribute('playsinline', '');
        return video.play();
      })
      .then(() => {
        const tick = () => {
          if (stopped) return;
          const hit = J.qr.decodeFrame(video);
          if (hit) { stop(); onHit(analyze(hit.text)); return; }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      })
      .catch(err => { if (onError) onError(err); });

    function stop() {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach(t => t.stop());
    }
    return stop;
  }

  J.scan = { analyze, readFile, startCamera };
})();
