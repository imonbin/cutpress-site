/* Shadertoy 互換のシェーダーを WebGL2 で動かす小さなプレイヤー
   使い方: CPShader.play(canvas, glslSource) → stop() を持つオブジェクトを返す
   対応: mainImage(out vec4 fragColor, in vec2 fragCoord), iResolution, iTime, iTimeDelta, iFrame, iMouse, iDate */
(function () {
  var HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n' +
    'uniform vec3 iResolution;uniform float iTime;uniform float iTimeDelta;uniform int iFrame;uniform vec4 iMouse;uniform vec4 iDate;\n' +
    'out vec4 cp_out;\n';
  var FOOT = '\nvoid main(){vec4 c=vec4(0.0,0.0,0.0,1.0);mainImage(c,gl_FragCoord.xy);cp_out=vec4(c.rgb,1.0);}\n';
  var VERT = '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';

  function compile(gl, type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { var e = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(e); }
    return s;
  }

  function play(canvas, code, opts) {
    opts = opts || {};
    var gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: !!opts.preserve });
    if (!gl) throw new Error('WebGL2 が使えません');
    var prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, HEAD + code + FOOT));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var U = {}; ['iResolution', 'iTime', 'iTimeDelta', 'iFrame', 'iMouse', 'iDate'].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
    var mouse = [0, 0, 0, 0], start = performance.now(), last = start, frame = 0, raf = 0, running = true;
    var scale = opts.scale || Math.min(window.devicePixelRatio || 1, 1.5);
    function size() {
      var w = Math.max(1, Math.round(canvas.clientWidth * scale)), h = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }
    function draw(tSec) {
      size(); gl.viewport(0, 0, canvas.width, canvas.height);
      var d = new Date();
      gl.uniform3f(U.iResolution, canvas.width, canvas.height, 1);
      gl.uniform1f(U.iTime, tSec); gl.uniform1f(U.iTimeDelta, 1 / 60); gl.uniform1i(U.iFrame, frame++);
      gl.uniform4fv(U.iMouse, mouse);
      gl.uniform4f(U.iDate, d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function loop(now) { if (!running) return; draw((now - start) / 1000); last = now; raf = requestAnimationFrame(loop); }
    function pos(e) {
      var r = canvas.getBoundingClientRect(), t = e.touches ? e.touches[0] : e;
      return [(t.clientX - r.left) * canvas.width / r.width, (r.bottom - t.clientY) * canvas.height / r.height];
    }
    canvas.addEventListener('pointermove', function (e) { if (e.buttons) { var p = pos(e); mouse[0] = p[0]; mouse[1] = p[1]; } });
    canvas.addEventListener('pointerdown', function (e) { var p = pos(e); mouse = [p[0], p[1], p[0], p[1]]; });
    canvas.addEventListener('pointerup', function () { mouse[2] = -Math.abs(mouse[2]); });
    if (opts.still !== undefined) { draw(opts.still); running = false; }
    else raf = requestAnimationFrame(loop);
    return {
      stop: function () { running = false; cancelAnimationFrame(raf); },
      resume: function () { if (!running) { running = true; start = performance.now() - (last - start); raf = requestAnimationFrame(loop); } },
      drawAt: function (t) { draw(t); }
    };
  }
  window.CPShader = { play: play };
})();
