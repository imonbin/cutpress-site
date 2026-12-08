/* シェーダーのページ：見えている間だけ動かす／コードのコピー */
(function () {
  function start(cv) {
    fetch(cv.dataset.src).then(function (r) { return r.text(); }).then(function (code) {
      try {
        var p = CPShader.play(cv, code);
        cv.parentNode.classList.add('is-live');
        if ('IntersectionObserver' in window) {
          new IntersectionObserver(function (es) { es.forEach(function (e) { e.isIntersecting ? p.resume() : p.stop(); }); }).observe(cv);
        }
      } catch (e) { console.warn('shader:', e.message); }
    });
  }
  document.querySelectorAll('canvas.sh-live').forEach(start);
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var t = document.querySelector(b.dataset.copy).textContent;
      var done = function () { var o = b.textContent; b.textContent = 'コピーしました'; setTimeout(function () { b.textContent = o; }, 1800); };
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(done);
      else { var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); done(); }
    });
  });
})();
