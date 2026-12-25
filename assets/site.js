/* CUTPRESS 共通スクリプト（合成スタジオ・色見本・見積・相談文・絞り込み） */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // ---------- 背景のうすい模様（日本時間の日付で毎日かわる） ----------
  try {
    var day = Math.floor((Date.now() + 9 * 3600e3) / 864e5);
    var n = ('0' + (day % 14)).slice(-2);
    document.body.style.backgroundImage = 'url(/assets/bg/bg-' + n + '.svg)';
    document.body.classList.add('has-bg');
  } catch (e) { /* 模様なしでも表示できる */ }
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
          if (el.parentNode && el.parentNode.classList) el.parentNode.classList.remove('limit');
          var k = el.getAttribute('data-kind') || '';
          el.style.display = (v === 'all' || k.indexOf(v) !== -1) ? '' : 'none';
        });
      });
    });
  });

  // ---------- もっと見る ----------
  $$('[data-more]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var g = $(btn.getAttribute('data-more'));
      if (g) g.classList.remove('limit');
      btn.remove();
    });
  });
  $$('[data-filters] button').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = $('[data-more="' + b.parentNode.getAttribute('data-filters').split(' ')[0] + '"]');
      if (m) m.remove();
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
    if (msgEl && params.get('from') === 'library' && !msgEl.value) {
      try { msgEl.value = sessionStorage.getItem('cutpress-library-ask') || ''; } catch (e) { /* 空のまま入力してもらう */ }
    }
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

  // ---------- 合成スタジオ（実物風ボディ・前後別デザイン） ----------
  var canvas = $('[data-studio-canvas]');
  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    var fontLink = document.createElement('link');
    fontLink.rel = 'stylesheet';
    fontLink.href = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@1,800&family=Bungee&family=Kaisei+Decol:wght@700&family=M+PLUS+Rounded+1c:wght@700;800;900&family=Yuji+Boku&display=swap';
    document.head.appendChild(fontLink);
    var atlas = new Image();
    var halfW = 887, atlasH = 887;
    var shirtCache = Object.create(null);
    var st = {
      shirt: '#171719', shirtName: 'ブラック', face: 'front', wear: '00085-CVT',
      designs: {
        front: { mode: 'text', text: 'MAKE SOME NOISE', font: 'heavy', ink: '#f7f5ed', inkName: 'ホワイト', size: 1, x: W / 2, y: H * .52, img: null },
        back:  { mode: 'text', text: '', font: 'heavy', ink: '#f7f5ed', inkName: 'ホワイト', size: 1, x: W / 2, y: H * .52, img: null }
      }
    };
    var q = function (n) { return document.querySelector('[data-studio="' + n + '"]'); };
    var design = function () { return st.designs[st.face]; };
    if (params.get('wear') && q('wear')) { q('wear').value = params.get('wear'); }

    function hexRgb(hex) {
      var n = parseInt(String(hex || '#171719').replace('#', ''), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function getShirt(face) {
      if (!atlas.complete || !atlas.naturalWidth) return null;
      var key = face + '|' + st.shirt;
      if (shirtCache[key]) return shirtCache[key];
      var sx = face === 'front' ? 0 : halfW;
      var tmp = document.createElement('canvas');
      tmp.width = halfW; tmp.height = atlasH;
      var tctx = tmp.getContext('2d', { willReadFrequently: true });
      tctx.drawImage(atlas, sx, 0, halfW, atlasH, 0, 0, halfW, atlasH);
      var pixels = tctx.getImageData(0, 0, halfW, atlasH);
      var data = pixels.data, base = hexRgb(st.shirt);
      for (var i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        var lum = (data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722) / 255;
        var shade = Math.max(.66, Math.min(1.20, .66 + lum * 2.7));
        data[i] = Math.min(255, base[0] * shade);
        data[i + 1] = Math.min(255, base[1] * shade);
        data[i + 2] = Math.min(255, base[2] * shade);
      }
      tctx.putImageData(pixels, 0, 0);
      shirtCache[key] = tmp;
      return tmp;
    }
    function fontFor(base, font) {
      if (font === 'standard') return '500 ' + base + 'px "Noto Sans JP", sans-serif';
      if (font === 'pop') return '900 ' + base + 'px "M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", "Noto Sans JP", sans-serif';
      if (font === 'brush') return '400 ' + base + 'px "Yuji Boku", "Yuji Syuku", "Hiragino Mincho ProN", serif';
      if (font === 'impact') return '900 ' + base + 'px "Bungee", "Arial Black", "Noto Sans JP", sans-serif';
      if (font === 'slanted') return 'italic 800 ' + base + 'px "Barlow Condensed", "Noto Sans JP", sans-serif';
      if (font === 'serif') return '700 ' + base + 'px "Kaisei Decol", "Yu Mincho", "Hiragino Mincho ProN", serif';
      return '900 ' + base + 'px "Arial Black", "Noto Sans JP", sans-serif';
    }
    function drawArtwork(d) {
      // A larger, centered torso print zone, with enough room for front and back artwork.
      ctx.save();
      ctx.beginPath(); ctx.rect(W * .28, H * .30, W * .44, H * .53); ctx.clip();
      ctx.globalAlpha = .96;
      if (d.mode === 'image' && d.img) {
        var iw = W * .42 * d.size, ih = iw * d.img.height / d.img.width;
        ctx.drawImage(d.img, d.x - iw / 2, d.y - ih / 2, iw, ih);
      } else if (d.mode === 'text' && d.text.trim()) {
        ctx.fillStyle = d.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var lines = d.text.split(String.fromCharCode(10)).slice(0, 4);
        var px = W * .105 * d.size, maxW = W * .43 * d.size;
        ctx.font = fontFor(px, d.font);
        var widest = Math.max.apply(null, lines.map(function (l) { return ctx.measureText(l).width; }).concat([1]));
        if (widest > maxW) { px = px * maxW / widest; ctx.font = fontFor(px, d.font); }
        var lh = px * 1.15;
        if (d.font === 'slanted') {
          ctx.save(); ctx.translate(d.x, d.y); ctx.transform(1, 0, -.18, 1, 0, 0); ctx.translate(-d.x, -d.y);
        }
        lines.forEach(function (line, index) {
          ctx.fillText(line, d.x, d.y + (index - (lines.length - 1) / 2) * lh);
        });
        if (d.font === 'slanted') ctx.restore();
      }
      ctx.restore();
    }
    function redraw() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#F5F1E9'; ctx.fillRect(0, 0, W, H);
      var shirt = getShirt(st.face);
      if (shirt) {
        ctx.save();
        ctx.shadowColor = 'rgba(30,26,20,.14)'; ctx.shadowBlur = W * .012; ctx.shadowOffsetY = W * .008;
        ctx.drawImage(shirt, W * .006, H * .006, W * .988, H * .988);
        ctx.restore();
        drawArtwork(design());
      } else {
        ctx.fillStyle = '#615e58'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '500 22px "Noto Sans JP", sans-serif';
        ctx.fillText('Tシャツ画像を読み込み中…', W / 2, H / 2);
      }
      ctx.fillStyle = 'rgba(42,40,36,.62)';
      ctx.font = '500 ' + W * .026 + 'px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText((st.face === 'front' ? '前面' : '背面') + '　' + st.wear + '　イメージ図', W * .03, H * .97);
    }
    function setMode(mode) {
      var d = design();
      d.mode = mode;
      $$('[data-studio-mode]').forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-studio-mode') === mode ? 'true' : 'false');
      });
      $$('[data-studio-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-studio-pane') !== mode; });
    }
    function loadFace() {
      var d = design();
      if (q('text')) q('text').value = d.text;
      if (q('font')) q('font').value = d.font;
      if (q('ink')) q('ink').value = d.ink;
      if (q('size')) q('size').value = Math.round(d.size * 100);
      var sizeLabel = $('[data-studio-size]');
      if (sizeLabel && q('size')) sizeLabel.textContent = q('size').value + '%';
      var faceHint = $('[data-studio-face-hint]');
      if (faceHint) faceHint.textContent = st.face === 'front'
        ? '前面の文字・画像を設定しています。背面へ切り替えると、背面用のデザインを別に設定できます。'
        : '背面の文字・画像を設定しています。前面のデザインとは別に保存されます。';
      setMode(d.mode);
      redraw();
    }
    function syncDesign() {
      var d = design();
      if (q('text')) d.text = q('text').value;
      if (q('font')) d.font = q('font').value;
      var ink = q('ink');
      if (ink) { d.ink = ink.value; d.inkName = ink.options[ink.selectedIndex].text; }
      if (q('size')) {
        d.size = q('size').value / 100;
        var label = $('[data-studio-size]'); if (label) label.textContent = q('size').value + '%';
      }
      redraw();
    }
    if (q('wear')) q('wear').addEventListener('input', function () { st.wear = q('wear').value; redraw(); });
    if (q('shirt')) q('shirt').addEventListener('input', function () {
      st.shirt = q('shirt').value; st.shirtName = q('shirt').options[q('shirt').selectedIndex].text;
      shirtCache = Object.create(null); redraw();
    });
    if (q('face')) q('face').addEventListener('change', function () { st.face = q('face').value; loadFace(); });
    ['text', 'font', 'ink', 'size'].forEach(function (name) {
      var el = q(name); if (el) el.addEventListener('input', syncDesign);
    });
    $$('[data-studio-mode]').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.getAttribute('data-studio-mode')); redraw(); });
    });
    var file = q('image');
    if (file) file.addEventListener('change', function () {
      var f = file.files && file.files[0]; if (!f) return;
      var targetFace = st.face;
      var img = new Image();
      img.onload = function () { st.designs[targetFace].img = img; if (st.face === targetFace) redraw(); };
      img.src = URL.createObjectURL(f);
    });
    function point(e) {
      var r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
    }
    var drag = false;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', function (e) {
      drag = true; canvas.setPointerCapture(e.pointerId);
      var p = point(e); design().x = p.x; design().y = p.y; redraw();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var p = point(e), d = design();
      d.x = Math.max(W * .28, Math.min(W * .72, p.x));
      d.y = Math.max(H * .30, Math.min(H * .83, p.y));
      redraw();
    });
    canvas.addEventListener('pointerup', function () { drag = false; });
    canvas.addEventListener('pointercancel', function () { drag = false; });
    var center = $('[data-studio-center]');
    if (center) center.addEventListener('click', function () { design().x = W / 2; design().y = H * .52; redraw(); });
    var reset = $('[data-studio-reset]');
    if (reset) reset.addEventListener('click', function () { location.href = location.pathname; });
    var png = $('[data-studio-png]');
    if (png) png.addEventListener('click', function () {
      var a = document.createElement('a');
      a.download = 'cutpress-mockup-' + (st.face === 'front' ? 'front' : 'back') + '.png';
      a.href = canvas.toDataURL('image/png'); document.body.appendChild(a); a.click(); a.remove();
    });
    var memo = $('[data-studio-memo]');
    if (memo) memo.addEventListener('click', function () {
      var label = function (d) { return d.mode === 'image' ? (d.img ? 'アップロード画像' : '画像未設定') : (d.text || '文字未入力').replace(new RegExp(String.fromCharCode(10), 'g'), ' / '); };
      copyText([
        '【CUTPRESS 仕様メモ】', 'ウェア：' + st.wear, 'Tシャツの色：' + st.shirtName,
        '前面：' + label(st.designs.front), '前面プリント色：' + st.designs.front.inkName,
        '背面：' + label(st.designs.back), '背面プリント色：' + st.designs.back.inkName,
        '現在表示：' + (st.face === 'front' ? '前面' : '背面'), '※合成画像は完成イメージです。'
      ].join(String.fromCharCode(10)));
    });
    atlas.onload = function () { shirtCache = Object.create(null); redraw(); };
    atlas.onerror = function () {
      ctx.fillStyle = '#7a2d25'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '500 20px "Noto Sans JP", sans-serif'; ctx.fillText('Tシャツ画像を読み込めませんでした', W / 2, H / 2);
    };
    atlas.src = 'assets/img/assets-shader-temp.webp';
    if (q('wear')) st.wear = q('wear').value;
    if (q('shirt')) { st.shirt = q('shirt').value; st.shirtName = q('shirt').options[q('shirt').selectedIndex].text; }
    loadFace();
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

