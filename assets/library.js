// ライブラリ：作品を探して、「形・画風・動き」を1つずつ選び、相談文やAIへの指示文にまとめる
(function () {
  'use strict';
  var root = document.getElementById('library'), src = document.getElementById('library-data');
  if (!root || !src) return;
  var items = JSON.parse(src.textContent), byId = {};
  items.forEach(function (x) {
    byId[x.id] = x;
    x.find = norm([x.id, x.kind, x.title, x.note, x.style, x.tags.join(' '), (x.spec || []).map(function (s) { return s[1]; }).join(' ')].join(' '));
  });
  var KINDS = ['Tシャツ案', 'AIアート', 'アニメーション', 'シェーダー'];
  var SLOTS = [['shape', '形', 'Tシャツ案'], ['style', '画風', 'AIアート'], ['motion', '動き・模様', 'アニメーション']];
  var PAGE = 24, KEY = 'cutpress-library-mix';

  // 全角・半角、大文字・小文字、ひらがな・カタカナの違いを気にせず探せるようにそろえる
  function norm(s) {
    return String(s).normalize('NFKC').toLowerCase().replace(/[\u30a1-\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 96); });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function $(s, r) { return (r || root).querySelector(s); }

  // ---------- 状態 ----------
  var q = new URLSearchParams(location.search);
  var st = { kind: q.get('kind') || '', style: q.get('style') || '', q: q.get('q') || '', sort: 'new', n: PAGE };
  if (KINDS.indexOf(st.kind) < 0) st.kind = '';
  var order = null, list = [], mix = {};
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    SLOTS.forEach(function (s) { var x = byId[saved[s[0]]]; if (x && x.slot === s[0]) mix[s[0]] = x.id; });
  } catch (e) { /* 保存できない環境でも使える */ }

  // ---------- 画面の骨組み ----------
  function count(k) { return items.filter(function (x) { return !k || x.kind === k; }).length; }
  root.innerHTML =
    '<div class="filters lib-kinds" role="group" aria-label="種類で絞り込む">' + [''].concat(KINDS).map(function (k) {
      return '<button type="button" data-kind="' + k + '">' + (k || 'すべて') + '<b>' + count(k) + '</b></button>';
    }).join('') + '</div>' +
    '<div class="lib-tools"><input type="search" aria-label="言葉で探す" placeholder="言葉で探す（例：円、版画、波、マスタード）">' +
    '<select data-style aria-label="作風で絞り込む"></select>' +
    '<select data-sort aria-label="並び順"><option value="new">新しい順</option><option value="old">古い順</option><option value="mixed">シャッフル</option></select></div>' +
    '<div class="lib-bar"><p role="status" aria-live="polite"></p><div><button type="button" class="lib-text" data-lucky>おまかせで1点</button><button type="button" class="lib-text" data-reset>条件をリセット</button></div></div>' +
    '<div class="lib-grid"></div><div class="lib-more"><button type="button" class="btn btn-line" data-next></button></div>' +
    '<div class="lib-dock" role="region" aria-label="組み合わせ"><div class="wrap"></div></div>';
  var input = $('input'), styleSel = $('[data-style]'), sortSel = $('[data-sort]'), grid = $('.lib-grid'), dock = $('.lib-dock .wrap');

  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

  // ---------- 一覧 ----------
  function drawStyles() {
    var c = {};
    items.forEach(function (x) { if (x.style && (!st.kind || x.kind === st.kind)) c[x.style] = (c[x.style] || 0) + 1; });
    if (!c[st.style]) st.style = '';
    styleSel.innerHTML = '<option value="">すべての作風</option>' + Object.keys(c).map(function (k) { return '<option value="' + esc(k) + '">' + esc(k) + '（' + c[k] + '）</option>'; }).join('');
    styleSel.value = st.style;
    styleSel.disabled = !Object.keys(c).length;
  }
  function card(x) {
    var tags = [x.style].concat(x.tags).filter(Boolean);
    return '<article class="lib-card"><button type="button" class="lib-open" data-open="' + x.id + '"><span class="lib-img"><img src="' + esc(x.img) + '" alt="" loading="lazy">' +
      (x.video ? '<span class="lib-play">▶ 動画</span>' : '') + '</span><span class="lib-meta"><span>' + esc(x.kind) + '</span><span>No.' + ('00' + x.no).slice(-3) + '</span></span>' +
      '<span class="lib-name">' + esc(x.title) + '</span><span class="lib-note">' + esc(x.note) + '</span></button>' +
      '<div class="lib-tags">' + tags.map(function (t) { return '<button type="button" data-tag="' + esc(t) + '">#' + esc(t) + '</button>'; }).join('') + '</div>' +
      addBtn(x, 'lib-add') + '</article>';
  }
  function slotName(x) { return SLOTS.filter(function (s) { return s[0] === x.slot; })[0][1]; }
  function addLabel(x) { return mix[x.slot] === x.id ? '「' + slotName(x) + '」に選択中' : '「' + slotName(x) + '」に選ぶ'; }
  function addBtn(x, cls) { return '<button type="button" class="' + cls + '" data-add="' + x.id + '" aria-pressed="' + (mix[x.slot] === x.id) + '">' + addLabel(x) + '</button>'; }

  function draw(keepOrder) {
    var words = norm(st.q).split(/\s+/).filter(Boolean);
    drawStyles();
    list = items.filter(function (x) {
      return (!st.kind || x.kind === st.kind) && (!st.style || x.style === st.style) && words.every(function (w) { return x.find.indexOf(w) >= 0; });
    });
    if (st.sort === 'old') list.reverse();
    if (st.sort === 'mixed') {
      if (!keepOrder || !order) { order = {}; shuffle(items.slice()).forEach(function (x, i) { order[x.id] = i; }); }
      list.sort(function (a, b) { return order[a.id] - order[b.id]; });
    }
    root.querySelectorAll('[data-kind]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-kind') === st.kind)); });
    if (input.value !== st.q) input.value = st.q;
    sortSel.value = st.sort;
    $('.lib-bar p').textContent = list.length + '点';
    grid.innerHTML = list.slice(0, st.n).map(card).join('');
    if (!list.length) grid.innerHTML = '<p class="lib-empty" style="grid-column:1/-1">見つかりませんでした。言葉を短くするか、条件をリセットしてください。</p>';
    var rest = list.length - st.n, nx = $('[data-next]');
    nx.hidden = rest <= 0; nx.textContent = 'もっと見る（残り' + rest + '点）';
    var p = new URLSearchParams();
    ['kind', 'style', 'q'].forEach(function (k) { if (st[k]) p.set(k, st[k]); });
    history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : '') + location.hash);
  }

  // ---------- 組み合わせの枠 ----------
  function drawMix() {
    try { localStorage.setItem(KEY, JSON.stringify(mix)); } catch (e) { /* 保存なしで続ける */ }
    var n = 0;
    dock.innerHTML = SLOTS.map(function (s) {
      var x = byId[mix[s[0]]]; if (x) n++;
      return x ? '<button type="button" class="lib-slot" data-open="' + x.id + '"><img src="' + esc(x.img) + '" alt=""><span>' + s[1] + '<strong>' + esc(x.title) + '</strong></span></button>'
        : '<button type="button" class="lib-slot" data-go="' + s[2] + '"><span>' + s[1] + '<strong>選ぶ</strong></span></button>';
    }).join('') + '<div class="lib-dock-act"><button type="button" class="lib-text" data-random>おまかせ</button>' +
      '<button type="button" class="btn btn-primary" data-mix' + (n ? '' : ' disabled') + '>組み合わせる（' + n + '/3）</button></div>';
    document.querySelectorAll('[data-add]').forEach(function (b) {
      var x = byId[b.getAttribute('data-add')];
      b.setAttribute('aria-pressed', String(mix[x.slot] === x.id)); b.textContent = addLabel(x);
    });
  }
  function toggle(x) { if (mix[x.slot] === x.id) delete mix[x.slot]; else mix[x.slot] = x.id; drawMix(); }

  function mixText() {
    var a = byId[mix.shape], b = byId[mix.style], c = byId[mix.motion], t = ['Tシャツの図案を1つ考えてください。'];
    if (a) t.push('・形のもと：「' + a.title + '」。' + a.note);
    if (b) t.push('・画風のもと：' + b.style + '風。「' + b.title + '」のような雰囲気。' + b.note);
    if (c) t.push('・動きや模様のもと：「' + c.title + '」' + (c.style ? '（' + c.style + '）' : '') + '。' + c.note);
    if (a) t.push('・色のもと：ボディは' + a.spec[1][1] + '、シートは' + a.spec[0][1] + '。');
    t.push('・条件：1〜2色のカッティングシートで作れる、はっきりした太い形。文字、細い線、グラデーション、細かい抜きは使わない。');
    return t.join('\n');
  }

  // ---------- 拡大・詳細 ----------
  var dlg = document.createElement('dialog'), cur = null;
  dlg.className = 'lib-dlg';
  document.body.appendChild(dlg);
  var CLOSE = '<button type="button" class="lib-x" data-close aria-label="閉じる">×</button>';
  function open() { if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }

  function show(x) {
    cur = x;
    var spec = [['種類', x.kind], ['作風', x.style]].concat(x.spec || []).concat([['公開日', x.date.replace(/-/g, '.')]]).filter(function (s) { return s[1]; });
    dlg.setAttribute('aria-label', x.title);
    dlg.innerHTML = CLOSE + '<div class="lib-detail"><div class="lib-view">' +
      (x.video ? '<video src="' + esc(x.video) + '" poster="' + esc(x.img) + '" autoplay muted loop playsinline controls></video>' : '<img src="' + esc(x.img) + '" alt="' + esc(x.title) + '">') +
      '</div><div class="lib-info"><p class="design-meta">' + esc(x.kind) + '　No.' + ('00' + x.no).slice(-3) + '</p><h2>' + esc(x.title) + '</h2><p>' + esc(x.note) + '</p><dl>' +
      spec.map(function (s) { return '<dt>' + esc(s[0]) + '</dt><dd>' + esc(s[1]) + '</dd>'; }).join('') + '</dl>' +
      '<div class="lib-pal" role="group" aria-label="画像の色（押すと色番号をコピー）"></div>' + addBtn(x, 'btn btn-primary') +
      '<div class="lib-links">' + (x.link ? '<a href="' + esc(x.link) + '">' + esc(x.linkText) + '</a>' : '') +
      '<a href="' + esc(x.video || x.img) + '" target="_blank" rel="noopener">大きく開く</a><button type="button" class="lib-text" data-share>リンクをコピー</button></div>' +
      '<div class="lib-step"><button type="button" class="lib-text" data-step="-1">← 前へ</button><button type="button" class="lib-text" data-step="1">次へ →</button></div></div></div>';
    history.replaceState(null, '', location.pathname + location.search + '#' + x.id);
    open(); palette(x);
  }
  function step(n) {
    var i = list.indexOf(cur), l = i < 0 ? items : list;
    show(l[(l.indexOf(cur) + n + l.length) % l.length]);
  }
  function showMix() {
    cur = null;
    dlg.setAttribute('aria-label', '組み合わせ');
    dlg.innerHTML = CLOSE + '<div class="lib-mix"><h2>この組み合わせで考える</h2><div class="lib-mix-row">' + SLOTS.map(function (s) {
      var x = byId[mix[s[0]]];
      return '<div>' + (x ? '<img src="' + esc(x.img) + '" alt="">' : '<span class="lib-none">未選択</span>') + '<p><small>' + s[1] + '</small>' + (x ? esc(x.title) : '―') + '</p></div>';
    }).join('') + '</div><label for="lib-out">相談文・AIへの指示文（書きかえできます）</label><textarea id="lib-out"></textarea>' +
      '<div class="actions"><button type="button" class="btn btn-primary" data-ask>この内容で相談する</button><button type="button" class="btn btn-line" data-copytext>文章をコピー</button>' +
      '<a href="https://gen.cutpress.net/" target="_blank" rel="noopener">AIジェネレーターを開く</a><button type="button" class="lib-text" data-clear>選んだものを空にする</button></div></div>';
    dlg.querySelector('textarea').value = mixText();
    open();
  }

  // 画像からよく使われている色を5つ選ぶ
  function palette(x) {
    var im = new Image();
    im.onload = function () {
      if (cur !== x) return;
      try {
        var c = document.createElement('canvas'), g = c.getContext('2d'), m = {}, out = [];
        c.width = c.height = 48; g.drawImage(im, 0, 0, 48, 48);
        var d = g.getImageData(0, 0, 48, 48).data;
        for (var i = 0; i < d.length; i += 4) {
          var k = (d[i] >> 5) + '-' + (d[i + 1] >> 5) + '-' + (d[i + 2] >> 5), v = m[k] || (m[k] = [0, 0, 0, 0]);
          v[0]++; v[1] += d[i]; v[2] += d[i + 1]; v[3] += d[i + 2];
        }
        Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b[0] - a[0]; }).forEach(function (v) {
          var p = [v[1] / v[0], v[2] / v[0], v[3] / v[0]].map(Math.round);
          if (out.length < 5 && out.every(function (o) { return Math.abs(o[0] - p[0]) + Math.abs(o[1] - p[1]) + Math.abs(o[2] - p[2]) > 70; })) out.push(p);
        });
        dlg.querySelector('.lib-pal').innerHTML = out.map(function (p) {
          var h = '#' + p.map(function (n) { return ('0' + n.toString(16)).slice(-2); }).join('').toUpperCase();
          return '<button type="button" data-color="' + h + '" style="background:' + h + '" aria-label="' + h + ' をコピー" title="' + h + '"></button>';
        }).join('');
      } catch (e) { /* 色見本なしでも使える */ }
    };
    im.src = x.img;
  }

  function copy(text, btn) {
    var old = btn.getAttribute('data-label') || btn.textContent;
    btn.setAttribute('data-label', old);
    function done(ok) {
      if (btn.hasAttribute('data-color')) { btn.textContent = ok ? '✓' : ''; btn.style.color = '#fff'; btn.style.textShadow = '0 0 3px #000'; }
      else btn.textContent = ok ? 'コピーしました' : 'コピーできませんでした';
      setTimeout(function () { btn.textContent = btn.hasAttribute('data-color') ? '' : old; }, 1600);
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
    else done(false);
  }

  // ---------- 操作 ----------
  function onClick(e) {
    var b = e.target.closest('button'); if (!b) return;
    var a = function (n) { return b.getAttribute('data-' + n); }, has = function (n) { return b.hasAttribute('data-' + n); };
    if (has('kind')) { st.kind = a('kind'); st.n = PAGE; draw(); }
    else if (has('open')) show(byId[a('open')]);
    else if (has('add')) toggle(byId[a('add')]);
    else if (has('tag')) { st.q = a('tag'); st.style = ''; st.n = PAGE; draw(); root.scrollIntoView(); }
    else if (has('go')) { st = { kind: a('go'), style: '', q: '', sort: st.sort, n: PAGE }; draw(); root.scrollIntoView(); }
    else if (has('next')) {
      var from = st.n; st.n += PAGE; draw(true);
      var f = grid.children[from]; if (f) f.querySelector('button').focus({ preventScroll: true });
    }
    else if (has('lucky')) show(pick(list.length ? list : items));
    else if (has('reset')) { st = { kind: '', style: '', q: '', sort: 'new', n: PAGE }; draw(); }
    else if (has('random')) { SLOTS.forEach(function (s) { mix[s[0]] = pick(items.filter(function (x) { return x.slot === s[0]; })).id; }); drawMix(); }
    else if (has('mix')) showMix();
    else if (has('close')) dlg.close();
    else if (has('step')) step(+a('step'));
    else if (has('share')) copy(location.origin + location.pathname + '#' + cur.id, b);
    else if (has('color')) copy(a('color'), b);
    else if (has('copytext')) copy(dlg.querySelector('textarea').value, b);
    else if (has('clear')) { mix = {}; drawMix(); dlg.close(); }
    else if (has('ask')) {
      try { sessionStorage.setItem('cutpress-library-ask', dlg.querySelector('textarea').value); } catch (err) { /* 相談ページで入力してもらう */ }
      location.href = 'contact?from=library';
    }
  }
  root.addEventListener('click', onClick);
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); else onClick(e); });
  dlg.addEventListener('close', function () { dlg.innerHTML = ''; cur = null; history.replaceState(null, '', location.pathname + location.search); });
  dlg.addEventListener('keydown', function (e) {
    if (!cur || e.target.tagName === 'VIDEO') return;
    if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  });
  input.addEventListener('input', function () { st.q = input.value; st.n = PAGE; draw(true); });
  styleSel.addEventListener('change', function () { st.style = styleSel.value; st.n = PAGE; draw(true); });
  sortSel.addEventListener('change', function () { st.sort = sortSel.value; st.n = PAGE; draw(); });

  draw(); drawMix();
  if (byId[location.hash.slice(1)]) show(byId[location.hash.slice(1)]);
})();
