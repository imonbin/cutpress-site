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

  // ---------- 概算見積 ----------
  var est = $('[data-estimate]');
  if (est) {
    var yen = function (n) { return isFinite(n) ? Math.round(n).toLocaleString('ja-JP') + '円' : '—'; };
    var val = function (name) { var el = est.querySelector('[name="' + name + '"]'); var n = parseFloat(el && el.value); return isFinite(n) ? n : 0; };
    var calc = function () {
      var qty = Math.max(1, val('qty'));
      var cost = (val('bodyCost') + val('sheetCost') + val('laborCost')) * qty + val('setupCost') + val('shipCost');
      var m = Math.min(95, Math.max(0, val('margin'))) / 100;
      var total = cost / (1 - m);
      var r = {
        unit: yen(total / qty), total: yen(total), cost: yen(cost), profit: yen(total - cost),
        withTax: yen(total * (1 + val('tax') / 100))
      };
      Object.keys(r).forEach(function (k) { var el = $('[data-out="' + k + '"]'); if (el) el.textContent = r[k]; });
      return r;
    };
    $$('input', est).forEach(function (i) { i.addEventListener('input', calc); });
    calc();
    var cbtn = $('[data-copy-estimate]');
    if (cbtn) cbtn.addEventListener('click', function () {
      var r = calc();
      copyText('【CUTPRESS 概算の試算（参考）】\n枚数：' + val('qty') + '枚\n想定販売単価（税抜）：' + r.unit + '\n総額（税抜）：' + r.total +
        '\n合計原価：' + r.cost + '\n想定粗利益：' + r.profit + '\n税込総額（参考）：' + r.withTax + '\n※仮の数値による試算です。');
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
      return lines.join('\n');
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
      face: 'front', size: 1, x: W / 2, y: H * 0.42, img: null, wear: '00085-CVT' };
    var q = function (n) { return document.querySelector('[data-studio="' + n + '"]'); };
    if (params.get('wear') && q('wear')) { q('wear').value = params.get('wear'); }

    function shirtPath() {
      var p = new Path2D();
      var cx = W / 2, top = H * 0.12, sh = W * 0.30, bw = W * 0.27, bottom = H * 0.92;
      p.moveTo(cx - W * 0.08, top);
      p.quadraticCurveTo(cx, top + (st.face === 'front' ? H * 0.07 : H * 0.02), cx + W * 0.08, top);
      p.lineTo(cx + sh, top + H * 0.04);
      p.lineTo(cx + W * 0.47, top + H * 0.20);
      p.lineTo(cx + W * 0.38, top + H * 0.28);
      p.lineTo(cx + bw, top + H * 0.22);
      p.lineTo(cx + bw, bottom);
      p.lineTo(cx - bw, bottom);
      p.lineTo(cx - bw, top + H * 0.22);
      p.lineTo(cx - W * 0.38, top + H * 0.28);
      p.lineTo(cx - W * 0.47, top + H * 0.20);
      p.lineTo(cx - sh, top + H * 0.04);
      p.closePath();
      return p;
    }
    function fontFor(base) {
      if (st.font === 'serif') return '700 ' + base + 'px "Times New Roman", "Hiragino Mincho ProN", serif';
      if (st.font === 'standard') return '500 ' + base + 'px "Noto Sans JP", sans-serif';
      return '900 ' + base + 'px "Arial Black", "Noto Sans JP", sans-serif';
    }
    function redraw() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#ECE9E1'; ctx.fillRect(0, 0, W, H);
      var path = shirtPath();
      ctx.fillStyle = st.shirt; ctx.fill(path);
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.stroke(path);
      ctx.save(); ctx.clip(path);
      if (st.mode === 'image' && st.img) {
        var w = W * 0.34 * st.size, h = w * st.img.height / st.img.width;
        ctx.drawImage(st.img, st.x - w / 2, st.y - h / 2, w, h);
      } else {
        ctx.fillStyle = st.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var lines = (st.text || '').split('\n').slice(0, 4);
        var px = W * 0.075 * st.size, maxW = W * 0.40 * st.size;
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
    if (center) center.addEventListener('click', function () { st.x = W / 2; st.y = H * 0.42; redraw(); });
    var reset = $('[data-studio-reset]');
    if (reset) reset.addEventListener('click', function () { location.href = location.pathname; });
    var png = $('[data-studio-png]');
    if (png) png.addEventListener('click', function () {
      var a = document.createElement('a'); a.download = 'cutpress-mockup.png'; a.href = canvas.toDataURL('image/png');
      document.body.appendChild(a); a.click(); a.remove();
    });
    var memo = $('[data-studio-memo]');
    if (memo) memo.addEventListener('click', function () {
      copyText('【CUTPRESS 仕様メモ】\nウェア：' + st.wear + '\nTシャツの色：' + st.shirtName + '\nシートの色（123プレミアム）：' + st.inkName +
        '\n面：' + (st.face === 'front' ? '前面' : '背面') + '\n内容：' + (st.mode === 'image' ? 'アップロード画像' : (st.text || '').replace(/\n/g, ' / ')) +
        '\n大きさ：' + Math.round(st.size * 100) + '%\n※合成画像はイメージです。');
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
