(function () {
  var KEY = "cp_cart", $ = function (i) { return document.getElementById(i); };
  var cart = {};
  try { cart = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  var adds = [].slice.call(document.querySelectorAll("[data-add]"));
  function draw() {
    // 表示中の曲は、いまの値段に合わせる
    adds.forEach(function (b) { if (cart[b.dataset.add]) cart[b.dataset.add] = { t: b.dataset.title, p: +b.dataset.price }; });
    try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {}
    var k = Object.keys(cart), sum = k.reduce(function (a, s) { return a + cart[s].p; }, 0);
    adds.forEach(function (b) { var on = !!cart[b.dataset.add]; b.setAttribute("aria-pressed", on); b.querySelector("span").textContent = on ? "カートから出す" : "カートに入れる"; });
    $("sh-cart").hidden = !k.length;
    $("sh-sum").textContent = (cart.all ? cart.all.t : k.length + "曲") + "　" + sum.toLocaleString("ja-JP") + "円";
    $("sh-err").textContent = "";
  }
  adds.forEach(function (b) {
    b.onclick = function () {
      var s = b.dataset.add;
      if (cart[s]) delete cart[s];
      else { if (s === "all") cart = {}; else delete cart.all; cart[s] = { t: b.dataset.title, p: +b.dataset.price }; }
      draw();
    };
  });
  $("sh-clear").onclick = function () { cart = {}; draw(); };
  var buy = $("sh-buy");
  buy.onclick = function () {
    buy.disabled = true; buy.textContent = "移動中…";
    var fail = function (m) { buy.disabled = false; buy.textContent = "支払いへ進む"; $("sh-err").textContent = m; };
    fetch("/api/shop/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: Object.keys(cart) }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.ok) { location.href = d.url; return; }
        if (d.error === "items") { cart = {}; draw(); return fail("販売が終わった曲がありました。もう一度選んでください。"); }
        fail(d.error === "nofile" ? "準備中の曲が入っています。少し時間をおいてお試しください。" : "支払い画面を開けませんでした。時間をおいてお試しください。");
      }).catch(function () { fail("通信できませんでした。もう一度お試しください。"); });
  };
  addEventListener("pageshow", function () { buy.disabled = false; buy.textContent = "支払いへ進む"; });
  draw();

  // 試聴（1曲ずつ）
  var au = new Audio(), now = null;
  function stop() { if (now) { now.setAttribute("aria-pressed", "false"); now.querySelector(".sh-bar").style.width = 0; } now = null; }
  document.querySelectorAll(".sh-play").forEach(function (b) {
    b.onclick = function () {
      if (now === b) { au.pause(); return stop(); }
      stop(); now = b; b.setAttribute("aria-pressed", "true"); au.src = b.dataset.src;
      au.play().catch(function () { if (now === b) stop(); });
    };
  });
  au.ontimeupdate = function () { if (now && au.duration) now.querySelector(".sh-bar").style.width = au.currentTime / au.duration * 100 + "%"; };
  au.onended = stop;

  // 上の「目」：指やマウスを追いかけ、試聴中は拍で動く
  var cv = $("sh-eyes"); if (!cv) return;
  var g = cv.getContext("2d"), W, H, mx = .7, my = .4, still = matchMedia("(prefers-reduced-motion:reduce)").matches, vis = true, raf = 0;
  function size() { var r = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * r; cv.height = H * r; g.setTransform(r, 0, 0, r, 0, 0); eyes(performance.now()); }
  function eyes(t) {
    t = still ? 0 : t / 1000; g.clearRect(0, 0, W, H);
    var c = Math.max(46, W / 18), amp = au.paused ? .12 : .3;
    for (var y = c / 2, j = 0; y < H + c; y += c, j++) for (var x = c / 2, i = 0; x < W + c; x += c, i++) {
      var v = .5 + .5 * Math.sin(i * .42 + j * .55 + t * (au.paused ? .4 : 3)) * Math.cos(i * .13 - j * .8), R = c * (.32 - amp + (amp + .12) * v);
      g.fillStyle = "#F5F3ED"; g.beginPath(); g.arc(x, y, Math.max(R, 2), 0, 7); g.fill();
      if (R > c * .2) { var a = Math.atan2(my * H - y, mx * W - x); g.fillStyle = "#171819"; g.beginPath(); g.arc(x + Math.cos(a) * R * .42, y + Math.sin(a) * R * .42, R * .44, 0, 7); g.fill(); }
    }
  }
  function loop(t) { eyes(t); raf = vis && !still ? requestAnimationFrame(loop) : 0; }
  addEventListener("pointermove", function (e) { var r = cv.getBoundingClientRect(); mx = (e.clientX - r.left) / r.width; my = (e.clientY - r.top) / r.height; if (still) eyes(0); }, { passive: true });
  addEventListener("resize", size); size();
  new IntersectionObserver(function (e) { vis = e[0].isIntersecting; if (vis && !raf) raf = requestAnimationFrame(loop); }).observe(cv);
})();
