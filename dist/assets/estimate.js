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

  Promise.all([get('data/estimate_config.json'), get('data/pricing.json'), get('data/wear.json'), get('data/price_list.json')]).then(function (d) {
    var C = d[0], P = d[1], W = d[2], PL = d[3];
    var round = function (n) { var s = C.round_to_yen || 10; return Math.ceil(n / s - 1e-9) * s; };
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
    el('size').innerHTML = PL.sizes.map(function (s, i) {
      return '<option value="' + i + '"' + (s.id === 'm' ? ' selected' : '') + '>' + esc(s.label + '（' + s.area + '・' + s.use + '）') + '</option>';
    }).join('');
    var sz = (P.suzuri && P.suzuri.items) || [], pf = (P.printify && P.printify.items) || [];
    el('suzuri').innerHTML = sz.filter(function (i) { return /Tシャツ|パーカー|バッグ|スウェット/.test(i.category); })
      .map(function (i) { return '<option value="' + i.id + '">' + esc(i.name) + '</option>'; }).join('');
    el('printify').innerHTML = pf.map(function (i, n) { return '<option value="' + n + '">' + esc(i.name) + '</option>'; }).join('');
    el('markup').value = Math.round(((P.margin != null ? P.margin : 0.3)) * 100);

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
      var size = PL.sizes[parseInt(el('size').value, 10) || 0];
      var special = el('special').checked;
      var m = Math.max(0, (parseFloat(el('markup').value) || 0) / 100);
      var tax = C.tax || 0.1;
      var w = W.find(function (x) { return x.code === el('wear').value; }) || W[0];

      // カットプレス（料金表 price_list.json から。税込）
      var si0 = parseInt(el('size').value, 10) || 0, zone = PL.sizes[si0], cz = C.print_sizes[si0] || C.print_sizes[0];
      var ti = PL.tiers.findIndex(function (t) { return qty >= t.min && qty <= t.max; }); if (ti < 0) ti = PL.tiers.length - 1;
      var floor1 = round((cz.sheet + cz.labor) * (1 + (PL.min_print_margin || 0.5)));
      var p1 = Math.max(zone.prices[ti], floor1);
      var printOne = p1 * (1 + (colors - 1) * PL.extra_color_rate) * (special ? 1 + PL.special_rate : 1);
      var costOne = (cz.sheet * (special ? (C.special_sheet_rate || 2) : 1) + cz.labor) * colors;
      printOne = Math.max(printOne, costOne * (1 + (PL.min_print_margin || 0.5)));
      var printUnit = round(printOne) * place;
      var bodyCost = (PL.body_cost_by_code || {})[w.code] || (PL.body_cost_by_kind || {})[w.kind] || 1000;
      var BR = PL.body_rule || { markup: .3, handling: 110, round: 10 };
      var bodyUnit = Math.ceil((bodyCost * (1 + BR.markup) + BR.handling) / BR.round - 1e-9) * BR.round;
      var shipRow = PL.shipping.find(function (s) { return qty <= s.max; }) || PL.shipping[PL.shipping.length - 1];
      var shipAsk = !!shipRow.ask, ship = shipAsk ? 0 : shipRow.yen;
      var priceTax = (bodyUnit + printUnit) * qty + big * PL.big_size_add + ship;
      out('cp-unit', yen(bodyUnit + printUnit));
      out('cp-total', yen(priceTax) + (shipAsk ? '＋送料' : ''));
      out('cp-days', PL.days || '');
      // オーナー用：原価（税抜）と利益
      var prints = colors * place;
      var cost = (bodyCost + (cz.sheet * (special ? (C.special_sheet_rate || 2) : 1) + cz.labor) * prints) * qty
        + ((C.shipping_cost || []).find(function (s) { return qty <= s.max; }) || { yen: 0 }).yen;
      var net = priceTax; // 原価も税込で見ているので、税込どうしで比べる
      out('cp-cost', yen(cost)); out('cp-profit', yen(net - cost)); out('cp-rate', Math.round((net - cost) / net * 100) + '%');
      out('cp-break', 'ウェア ' + yen(bodyUnit) + '　プリント ' + yen(printUnit) + '（' + zone.label + '・' + colors + '色・' + place + 'か所・' + PL.tiers[ti].label + '）×' + qty +
        '　送料 ' + (shipAsk ? '見積もり' : yen(ship)) + (big ? '　大きいサイズ ' + yen(big * PL.big_size_add) : '') + '　／原価はウェア ' + yen(bodyCost) + '・シートと作業 ' + yen((cz.sheet + cz.labor) * prints) + '（すべて税込）');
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
        L.w.name + '　' + L.qty + '枚　' + L.colors + '色・' + (L.place === 2 ? '前と後ろ' : '1か所') + '・' + L.size.label + '（' + L.size.area + '）' + (L.special ? '・特殊シート' : ''),
        '・カットプレス（カッティング圧着）：合計 ' + yen(L.cp) + '（送料込み）',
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
