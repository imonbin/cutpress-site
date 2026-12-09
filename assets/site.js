/* CUTPRESS 共通スクリプト（合成スタジオ・色見本・見積・相談文・絞り込み） */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var params = new URLSearchParams(location.search);

  // ---------- 小さな通知・コピー・保存 ----------
  var toastEl;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastEl._t); toastEl._t = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast('コピーしました'); }, function () { fallbackCopy(text); });
    } else { fallbackCopy(text); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('コピーしました'); } catch (e) { toast('コピーできませんでした'); }
    document.body.removeChild(ta);
  }
  function downloadText(text, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- 絞り込み（ウェア一覧・イベント） ----------
  $$('[data-filters]').forEach(function (box) {
    var target = box.getAttribute('data-filters');
    $$('button', box).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var v = btn.getAttribute('data-value');
        $$('button', box).forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        $$(target).forEach(function (el) {
          var k = el.getAttribute('data-kind') || '';
          el.style.display = (v === 'all' || k.indexOf(v) !== -1) ? '' : 'none';
        });
      });
    });
  });

  // ---------- 色見本 ----------
  var swatchBox = $('[data-swatches]');
  if (swatchBox) {
    var nameEl = $('[data-swatch-name]'), prevEls = $$('[data-swatch-preview]');
    $$('.swatch', swatchBox).forEach(function (b) {
      b.addEventListener('click', function () {
        $$('.swatch', swatchBox).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        if (nameEl) nameEl.textContent = b.getAttribute('data-name');
        prevEls.forEach(function (el) { el.style.color = b.getAttribute('data-hex'); });
      });
    });
  }

  // ---------- 相談文 ----------
  var form = $('[data-inquiry]');
  if (form) {
    var wearSel = form.querySelector('[name="wear"]');
    if (wearSel && params.get('wear')) wearSel.value = params.get('wear');
    var msgEl = form.querySelector('[name="message"]');
    if (msgEl && params.get('design') && !msgEl.value) msgEl.value = 'デザイン案 No.' + params.get('design').replace(/[^0-9]/g, '') + ' を使って作りたいです。';
    var out = $('[data-inquiry-out]');
    var draft = function () {
      var g = function (n) { var el = form.querySelector('[name="' + n + '"]'); return el ? (el.value || '').trim() : ''; };
      var lines = ['CUTPRESS 制作のご相談', '',
        'お名前：' + (g('name') || '未記入'),
        'ご連絡先：' + (g('reply') || '未記入'),
        '制作内容：' + g('kind'),
        '希望枚数：' + (g('quantity') ? g('quantity') + '枚' : '未定'),
        'ウェア：' + (g('wear') || '未定'),
        '希望納期：' + (g('date') || '未定'),
        '希望のシート色：' + (g('printcolor') || '未定'),
        '', '相談したいこと：', g('message') || '（未記入）'];
      return lines.join(String.fromCharCode(10));
    };
    var make = $('[data-make-inquiry]'), save = $('[data-save-inquiry]'), send = $('[data-send-inquiry]'), status = $('[data-send-status]');
    var openedAt = Date.now();
    $$('input, select, textarea', form).forEach(function (el) { el.addEventListener('input', function () { out.textContent = draft(); }); });
    if (make) make.addEventListener('click', function () { var t = draft(); out.textContent = t; copyText(t); });
    if (save) save.addEventListener('click', function () { var t = draft(); out.textContent = t; downloadText(t, 'cutpress-inquiry.txt'); });
    if (send) send.addEventListener('click', function () {
      var reply = form.querySelector('[name="reply"]'), msg = form.querySelector('[name="message"]');
      if (!reply.value.trim() || !reply.checkValidity()) { status.textContent = 'メールアドレスを正しく入力してください。'; reply.focus(); return; }
      if (!msg.value.trim()) { status.textContent = '相談したいことを入力してください。'; msg.focus(); return; }
      var payload = { elapsed: Date.now() - openedAt };
      ['name', 'reply', 'kind', 'quantity', 'wear', 'date', 'printcolor', 'message', 'website'].forEach(function (n) {
        var el = form.querySelector('[name="' + n + '"]'); payload[n] = el ? el.value : '';
      });
      out.textContent = draft();
      send.disabled = true; status.textContent = '送信しています…';
      fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        .then(function (r) { return r.json().catch(function () { return { ok: false, status: r.status }; }); })
        .then(function (res) {
          if (res.ok) {
            status.textContent = '送信しました。内容を確認して、メールでお返事します。';
            send.textContent = '送信しました';
          } else {
            send.disabled = false;
            var why = { setup: '受け取り先が未設定', send: 'メール送信でエラー', origin: '送信元が不一致', reply: 'メールアドレスの形式', message: '相談内容が空', format: 'データ形式', method: '送信方法' }[res.error] || ('不明 ' + (res.status || ''));
            status.textContent = '送信できませんでした（理由：' + why + (res.detail ? '／' + res.detail : '') + '）。お手数ですが「文章をコピー」して info@cutpress.net へメールでお送りください。';
          }
        })
        .catch(function (e) {
          send.disabled = false;
          status.textContent = '送信できませんでした（理由：通信エラー／' + (e && e.message || '') + '）。お手数ですが「文章をコピー」して info@cutpress.net へメールでお送りください。';
        });
    });
  }

  // ---------- 合成スタジオ ----------
  var canvas = $('[data-studio-canvas]');
  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    var st = { mode: 'text', text: 'MAKE SOME NOISE', font: 'heavy', ink: '#f7f5ed', inkName: 'ホワイト', shirt: '#171719', shirtName: 'ブラック',
      face: 'front', size: 1, x: W / 2, y: H * 0.50, img: null, wear: '00085-CVT' };
    var q = function (n) { return document.querySelector('[data-studio="' + n + '"]'); };
    if (params.get('wear') && q('wear')) { q('wear').value = params.get('wear'); }

    function shirtPath() {
      var p = new Path2D();
      var cx = W / 2, top = H * 0.18, bodyHalf = W * 0.17, bottom = H * 0.88;
      // Regular short-sleeve T-shirt silhouette: shoulder slope, sleeves, straight body, and hem.
      p.moveTo(cx - W * 0.065, top);
      p.quadraticCurveTo(cx, top + H * 0.075, cx + W * 0.065, top);
      p.lineTo(cx + W * 0.235, top + H * 0.045);
      p.quadraticCurveTo(cx + W * 0.275, top + H * 0.055, cx + W * 0.30, top + H * 0.085);
      p.lineTo(cx + W * 0.405, top + H * 0.205);
      p.lineTo(cx + W * 0.315, top + H * 0.315);
      p.lineTo(cx + W * 0.245, top + H * 0.275);
      p.lineTo(cx + bodyHalf, top + H * 0.235);
      p.lineTo(cx + bodyHalf, bottom);
      p.lineTo(cx - bodyHalf, bottom);
      p.lineTo(cx - bodyHalf, top + H * 0.235);
      p.lineTo(cx - W * 0.245, top + H * 0.275);
      p.lineTo(cx - W * 0.315, top + H * 0.315);
      p.lineTo(cx - W * 0.405, top + H * 0.205);
      p.lineTo(cx - W * 0.30, top + H * 0.085);
      p.quadraticCurveTo(cx - W * 0.275, top + H * 0.055, cx - W * 0.235, top + H * 0.045);
      p.closePath();
      return p;
    }
    var shirtPhoto = new Image();
    shirtPhoto.onload = function () { redraw(); };
    shirtPhoto.src = 'assets/img/wear-085.jpg';
    function productShirtPath() {
      var p = new Path2D(), sx = W / 800, sy = H * 0.75 / 600, oy = H * 0.07;
      function X(v) { return v * sx; }
      function Y(v) { return oy + v * sy; }
      p.moveTo(X(346), Y(14));
      p.quadraticCurveTo(X(400), Y(78), X(454), Y(14));
      p.lineTo(X(500), Y(31)); p.lineTo(X(670), Y(73));
      p.lineTo(X(740), Y(190)); p.lineTo(X(672), Y(300));
      p.lineTo(X(600), Y(230)); p.lineTo(X(600), Y(580));
      p.lineTo(X(200), Y(580)); p.lineTo(X(200), Y(230));
      p.lineTo(X(128), Y(300)); p.lineTo(X(60), Y(190));
      p.lineTo(X(130), Y(73)); p.lineTo(X(300), Y(31));
      p.closePath(); return p;
    }
    function fontFor(base) {
      if (st.font === 'serif') return '700 ' + base + 'px "Times New Roman", "Hiragino Mincho ProN", serif';
      if (st.font === 'standard') return '500 ' + base + 'px "Noto Sans JP", sans-serif';
      return '900 ' + base + 'px "Arial Black", "Noto Sans JP", sans-serif';
    }
    function redraw() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#ECE9E1'; ctx.fillRect(0, 0, W, H);
      var photoMode = st.wear === '00085-CVT' && shirtPhoto.complete && shirtPhoto.naturalWidth > 0;
      if (photoMode) {
        ctx.drawImage(shirtPhoto, 0, H * 0.07, W, H * 0.75);
        ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.88;
        ctx.fillStyle = st.shirt; ctx.fill(productShirtPath()); ctx.restore();
      } else {
        var path = shirtPath();
        ctx.save(); ctx.shadowColor = 'rgba(23,24,25,.12)'; ctx.shadowBlur = W * 0.012; ctx.shadowOffsetY = W * 0.008;
        ctx.fillStyle = st.shirt; ctx.fill(path); ctx.restore();
        ctx.lineWidth = Math.max(1.5, W * 0.002); ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.stroke(path);
        ctx.save(); ctx.strokeStyle = st.shirt.toLowerCase() === '#171719' ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.16)';
        ctx.lineWidth = Math.max(1, W * 0.0018); ctx.beginPath();
        ctx.ellipse(W / 2, H * 0.18 + H * 0.035, W * 0.061, H * 0.041, 0, 0, Math.PI); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W * 0.19, H * 0.385); ctx.lineTo(W * 0.255, H * 0.44);
        ctx.moveTo(W * 0.81, H * 0.385); ctx.lineTo(W * 0.745, H * 0.44);
        ctx.moveTo(W * 0.33, H * 0.862); ctx.lineTo(W * 0.67, H * 0.862); ctx.stroke(); ctx.restore();
      }
      // Keep print artwork inside the flat front/back panel, away from sleeves and seams.
      ctx.save();
      ctx.beginPath();
      if (photoMode) ctx.rect(W * 0.25, H * 0.33, W * 0.50, H * 0.42);
      else ctx.rect(W * 0.325, H * 0.29, W * 0.35, H * 0.52);
      ctx.clip();
      if (st.mode === 'image' && st.img) {
        var w = W * 0.28 * st.size, h = w * st.img.height / st.img.width;
        ctx.drawImage(st.img, st.x - w / 2, st.y - h / 2, w, h);
      } else {
        ctx.fillStyle = st.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var lines = (st.text || '').split(String.fromCharCode(10)).slice(0, 4);
        var px = W * 0.075 * st.size, maxW = W * 0.31 * st.size;
        ctx.font = fontFor(px);
        var widest = Math.max.apply(null, lines.map(function (l) { return ctx.measureText(l).width; }).concat([1]));
        if (widest > maxW) { px = px * maxW / widest; ctx.font = fontFor(px); }
        var lh = px * 1.15;
        lines.forEach(function (l, i) { ctx.fillText(l, st.x, st.y + (i - (lines.length - 1) / 2) * lh); });
      }
      ctx.restore();
      ctx.fillStyle = 'rgba(23,24,25,.55)'; ctx.font = '500 ' + W * 0.026 + 'px "Noto Sans JP", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText((st.face === 'front' ? '前面' : '背面') + '　' + st.wear + '　イメージ図', W * 0.03, H * 0.97);
    }
    function sync() {
      if (q('wear')) st.wear = q('wear').value;
      var s = q('shirt'); if (s) { st.shirt = s.value; st.shirtName = s.options[s.selectedIndex].text; }
      var k = q('ink'); if (k) { st.ink = k.value; st.inkName = k.options[k.selectedIndex].text; }
      if (q('face')) st.face = q('face').value;
      if (q('text')) st.text = q('text').value;
      if (q('font')) st.font = q('font').value;
      if (q('size')) { st.size = q('size').value / 100; var o = $('[data-studio-size]'); if (o) o.textContent = q('size').value + '%'; }
      redraw();
    }
    ['wear', 'shirt', 'ink', 'face', 'text', 'font', 'size'].forEach(function (n) { var el = q(n); if (el) el.addEventListener('input', sync); });
    $$('[data-studio-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        st.mode = b.getAttribute('data-studio-mode');
        $$('[data-studio-mode]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        $$('[data-studio-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-studio-pane') !== st.mode; });
        redraw();
      });
    });
    var file = q('image');
    if (file) file.addEventListener('change', function () {
      var f = file.files && file.files[0]; if (!f) return;
      var img = new Image();
      img.onload = function () { st.img = img; redraw(); };
      img.src = URL.createObjectURL(f);
    });
    function point(e) {
      var r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
    }
    var drag = false;
    canvas.addEventListener('pointerdown', function (e) { drag = true; canvas.setPointerCapture(e.pointerId); var p = point(e); st.x = p.x; st.y = p.y; redraw(); });
    canvas.addEventListener('pointermove', function (e) { if (!drag) return; var p = point(e); st.x = p.x; st.y = p.y; redraw(); });
    canvas.addEventListener('pointerup', function () { drag = false; });
    var center = $('[data-studio-center]');
    if (center) center.addEventListener('click', function () { st.x = W / 2; st.y = H * (st.wear === '00085-CVT' ? 0.50 : 0.42); redraw(); });
    var reset = $('[data-studio-reset]');
    if (reset) reset.addEventListener('click', function () { location.href = location.pathname; });
    var png = $('[data-studio-png]');
    if (png) png.addEventListener('click', function () {
      var a = document.createElement('a'); a.download = 'cutpress-mockup.png'; a.href = canvas.toDataURL('image/png');
      document.body.appendChild(a); a.click(); a.remove();
    });
    var memo = $('[data-studio-memo]');
    if (memo) memo.addEventListener('click', function () {
      copyText(['【CUTPRESS 仕様メモ】','ウェア：'+st.wear,'Tシャツの色：'+st.shirtName,'シートの色（123プレミアム）：'+st.inkName,'面：'+(st.face==='front'?'前面':'背面'),'内容：'+(st.mode==='image'?'アップロード画像':(st.text||'').replace(new RegExp(String.fromCharCode(10),'g'),' / ')),'大きさ：'+Math.round(st.size*100)+'%','※合成画像はイメージです。'].join(String.fromCharCode(10)))
    });
    sync();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
  }
})();
// お知らせ：次回の更新時刻を、見ている時点で計算し直す
(function () {
  var rows = document.querySelectorAll('.sched');
  if (!rows.length) return;
  var wd = '日月火水木金土';
  var now = new Date(Date.now() + 9 * 3600 * 1000); // 日本時間をUTCの値として扱う
  rows.forEach(function (r) {
    var day = r.getAttribute('data-day'), h = +r.getAttribute('data-h'), m = +r.getAttribute('data-m');
    var t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, m));
    // build.py の曜日は 月=0 … 日=6。JS は 日=0
    var jsDay = day === '' ? null : (+day + 1) % 7;
    while (t <= now || (jsDay !== null && t.getUTCDay() !== jsDay)) t = new Date(t.getTime() + 86400000);
    var el = r.querySelector('.next');
    if (el) el.textContent = (t.getUTCMonth() + 1) + '/' + t.getUTCDate() + '（' + wd[t.getUTCDay()] + '）' + h + ':' + (m < 10 ? '0' : '') + m;
  });
})();
