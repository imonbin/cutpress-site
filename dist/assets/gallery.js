// ギャラリーの拡大表示と、見えている動画だけ再生する処理
(function () {
  var tiles = Array.prototype.slice.call(document.querySelectorAll('.g-tile[data-lb]'));
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var v = e.target;
        if (e.isIntersecting) { v.preload = 'auto'; var p = v.play(); if (p && p.catch) p.catch(function () {}); } else v.pause();
      });
    }, { rootMargin: '100px' });
    document.querySelectorAll('.g-tile video, .feature video').forEach(function (v) { io.observe(v); });
  }
  if (!tiles.length || !window.HTMLDialogElement) return;
  var dlg = document.createElement('dialog');
  dlg.className = 'lb';
  dlg.innerHTML = '<div class="lb-inner"><div class="lb-media"></div><div class="lb-text"><h2></h2><p></p><a class="small"></a></div></div>' +
    '<button class="lb-close" type="button" aria-label="閉じる">×</button>' +
    '<button class="lb-nav lb-prev" type="button" aria-label="前へ">‹</button><button class="lb-nav lb-next" type="button" aria-label="次へ">›</button>';
  document.body.appendChild(dlg);
  var idx = 0;
  function visible() { return tiles.filter(function (t) { return !t.hidden && t.offsetParent !== null; }); }
  function show(t) {
    var list = visible(); idx = list.indexOf(t);
    var m = dlg.querySelector('.lb-media');
    m.innerHTML = t.hasAttribute('data-video')
      ? '<video src="' + t.getAttribute('href') + '" autoplay muted loop playsinline controls></video>'
      : '<img src="' + t.getAttribute('href') + '" alt="">';
    dlg.querySelector('h2').textContent = t.getAttribute('data-title') || '';
    dlg.querySelector('p').textContent = t.getAttribute('data-note') || '';
    var a = dlg.querySelector('.lb-text a');
    if (t.getAttribute('data-link')) { a.href = t.getAttribute('data-link'); a.textContent = t.getAttribute('data-link-text'); a.hidden = false; } else a.hidden = true;
    if (!dlg.open) dlg.showModal();
  }
  function step(n) { var list = visible(); if (!list.length) return; show(list[(idx + n + list.length) % list.length]); }
  tiles.forEach(function (t) { t.addEventListener('click', function (e) { e.preventDefault(); show(t); }); });
  dlg.querySelector('.lb-close').onclick = function () { dlg.close(); };
  dlg.querySelector('.lb-prev').onclick = function () { step(-1); };
  dlg.querySelector('.lb-next').onclick = function () { step(1); };
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', function () { dlg.querySelector('.lb-media').innerHTML = ''; });
  document.addEventListener('keydown', function (e) { if (!dlg.open) return; if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
})();
