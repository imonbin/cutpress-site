// かんたん見積もり：カットプレス（カッティング圧着）・SUZURI・Printify を並べて計算する
(function () {
  var root = document.querySelector('[data-quick-estimate]');
  if (!root) return;
  var $ = function (s) { return root.querySelector(s); };
  var el = function (n) { return root.querySelector('[name="' + n + '"]'); };
  var yen = function (n) { return isFinite(n) ? Math.round(n).toLocaleString('ja-JP') + '円' : '—'; };
  var out = function (k, v) { var e = root.querySelector('[data-o="' + k + '"]'); if (e) e.textContent = v; };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var get = function (u) { return fetch(u).then(function (r) { return r.json(); }); };

  Promise.all([get('data/estimate_config.json'), get('data/pricing.json'), get('data/wear.json')]).then(function (d) {
    var C = d[0], P = d[1], W = d[2];
    var round = function (n) { var s = C.round_to_yen || 10; return Math.ceil(n / s) * s; };
    var params = new URLSearchParams(location.search);

    // 選択肢をつくる
    var byKind = {};
    W.forEach(function (w) { (byKind[w.kind] = byKind[w.kind] || []).push(w); });
    el('wear').innerHTML = Object.keys(byKind).map(function (k) {
      return '<optgroup label="' + esc(k) + '">' + byKind[k].map(function (w) {
        return '<option value="' + esc(w.code) + '">' + esc(w.name) + '（' + esc(w.brand || '') + '）</option>';
      }).join('') + '</optgroup>';
    }).join('');
    if (params.get('wear')) el('wear').value = params.get('wear');
    el('size').innerHTML = C.print_sizes.map(function (s, i) {
      return '<option value="' + i + '"' + (s.id === 'm' ? ' selected' : '') + '>' + esc(s.label) + '</option>';
    }).join('');
    var sz = (P.suzuri && P.suzuri.items) || [], pf = (P.printify && P.printify.items) || [];
    el('suzuri').innerHTML = sz.filter(function (i) { return /Tシャツ|パーカー|バッグ|スウェット/.test(i.category); })
      .map(function (i) { return '<option value="' + i.id + '">' + esc(i.name) + '</option>'; }).join('');
    el('printify').innerHTML = pf.map(function (i, n) { return '<option value="' + n + '">' + esc(i.name) + '</option>'; }).join('');
    el('markup').value = Math.round((C.markup || 0.3) * 100);

    var wearCode = el('wear').value;
    var syncServices = function () {
      var w = W.find(function (x) { return x.code === el('wear').value; }) || W[0];
      var sid = (C.suzuri_default || {})[w.kind];
      if (sid && el('suzuri').querySelector('option[value="' + sid + '"]')) el('suzuri').value = String(sid);
      var bid = (C.printify_default || {})[w.kind];
      var pi = pf.findIndex(function (i) { return i.blueprint_id === bid; });
      if (pi >= 0) el('printify').value = String(pi);
    };
    syncServices();

    var owner = root.querySelector('.qe-owner-box');
    var setOwner = function () { root.classList.toggle('show-owner', owner.open); };
    owner.addEventListener('toggle', setOwner);
    if (params.get('owner')) { owner.open = true; setOwner(); }

    var last = {};
    var calc = function () {
      var qty = Math.max(1, Math.min(999, parseInt(el('qty').value, 10) || 1));
      var colors = parseInt(el('colors').value, 10) || 1;
      var place = parseInt(el('place').value, 10) || 1;
      var big = Math.max(0, Math.min(qty, parseInt(el('big').value, 10) || 0));
      var size = C.print_sizes[parseInt(el('size').value, 10) || 0];
      var special = el('special').checked;
      var m = Math.max(0, (parseFloat(el('markup').value) || 0) / 100);
      var tax = C.tax || 0.1;
      var w = W.find(function (x) { return x.code === el('wear').value; }) || W[0];

      // カットプレス
      var body = (C.body_cost_by_code || {})[w.code] || (C.body_cost_by_kind || {})[w.kind] || 800;
      var vr = 1;
      (C.volume_labor_rate || []).forEach(function (v) { if (qty >= v.min) vr = v.rate; });
      var prints = colors * place;
      var sheet = size.sheet * (special ? (C.special_sheet_rate || 2) : 1) * prints;
      var labor = size.labor * prints * vr;
      var setup = (C.setup_per_color || 0) * prints;
      var ship = (C.shipping.find(function (s) { return qty <= s.max; }) || C.shipping[C.shipping.length - 1]).yen;
      var cost = (body + sheet + labor) * qty + big * (C.big_size_add || 0) + setup + ship;
      var price = round(cost * (1 + m)) ;
      var priceTax = round(price * (1 + tax));
      out('cp-unit', yen(round(priceTax / qty)));
      out('cp-total', yen(priceTax));
      out('cp-days', C.days || '');
      out('cp-cost', yen(cost)); out('cp-profit', yen(price - cost)); out('cp-rate', Math.round((price - cost) / price * 100) + '%');
      out('cp-break', 'ボディ ' + yen(body) + '×' + qty + '　シート ' + yen(sheet) + '×' + qty + '　作業 ' + yen(labor) + '×' + qty +
        (vr < 1 ? '（' + Math.round((1 - vr) * 100) + '%引き）' : '') + '　準備 ' + yen(setup) + '　送料 ' + yen(ship) + (big ? '　大きいサイズ ' + yen(big * C.big_size_add) : ''));
      var link = root.querySelector('[data-o-href="cp-contact"]');
      if (link) link.href = 'contact.html?wear=' + encodeURIComponent(w.code);

      // SUZURI（仕入れ値は税込。送料は1注文ごと）
      var si = sz.find(function (i) { return String(i.id) === el('suzuri').value; });
      var szShip = (P.suzuri && P.suzuri.shipping_yen) || 780;
      if (si) {
        var sUnit = round(si.base_yen * (1 + m));
        var sTotal = sUnit * qty + szShip;
        var sCost = si.base_yen * qty + szShip;
        out('sz-unit', yen(sUnit)); out('sz-total', yen(sTotal));
        out('sz-cost', yen(sCost)); out('sz-profit', yen(sTotal - sCost)); out('sz-rate', Math.round((sTotal - sCost) / sTotal * 100) + '%');
        out('sz-days', (P.suzuri.days_min || 3) + '〜' + (P.suzuri.days_max || 12) + '日');
      }
      // Printify（base_yen は1枚目の送料込み。2枚目以降の送料は概算）
      var pi = pf[parseInt(el('printify').value, 10) || 0];
      if (pi) {
        var shipFirst = pi.ship_yen || 0, goods = pi.base_yen - shipFirst;
        var shipAll = shipFirst + Math.round(shipFirst * (C.printify_extra_ship_rate || 0.5)) * (qty - 1);
        var pUnit = round(goods * (1 + m));
        var pTotal = pUnit * qty + shipAll;
        var pCost = goods * qty + shipAll;
        out('pf-unit', yen(pUnit)); out('pf-total', yen(pTotal));
        out('pf-cost', yen(pCost)); out('pf-profit', yen(pTotal - pCost)); out('pf-rate', Math.round((pTotal - pCost) / pTotal * 100) + '%');
        var pdMin = (P.printify.prod_days_min || 2) + (P.printify.intl_days_min || 10), pdMax = (pi.production_days || P.printify.prod_days_max || 7) + (P.printify.intl_days_max || 30);
        out('pf-days', pdMin + '〜' + pdMax + '日（海外から発送）');
      }
      last = { qty: qty, w: w, colors: colors, place: place, size: size, special: special, cp: priceTax, si: si, sTotal: sTotal, pi: pi, pTotal: pTotal };
    };
    root.addEventListener('input', calc);
    root.addEventListener('change', function (e) { if (e.target.name === 'wear') syncServices(); calc(); });
    calc();

    var copy = root.querySelector('[data-qe-copy]');
    copy.addEventListener('click', function () {
      var L = last;
      var t = ['【CUTPRESS かんたん見積もり（概算）】',
        L.w.name + '　' + L.qty + '枚　' + L.colors + '色・' + (L.place === 2 ? '前と後ろ' : '1か所') + '・' + L.size.label.split('（')[0] + (L.special ? '・特殊シート' : ''),
        '・カットプレス（カッティング圧着）：合計 ' + yen(L.cp) + '（1枚 ' + yen(round(L.cp / L.qty)) + '）',
        L.si ? '・SUZURI（' + L.si.name + '）：合計 ' + yen(L.sTotal) + '（送料込み）' : '',
        L.pi ? '・Printify（' + L.pi.name + '）：合計 ' + yen(L.pTotal) + '（送料込み・概算）' : '',
        '※すべて税込の概算です。正式な金額はデザインを見てからお知らせします。'].filter(Boolean).join('\n');
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () {
        copy.textContent = 'コピーしました';
        setTimeout(function () { copy.textContent = 'この見積もりをコピー'; }, 1800);
      }, function () { window.prompt('コピーしてください', t); });
    });
  });
})();
