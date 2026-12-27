// CUTPRESS shader 024 "Ink Ridges" — 山水：墨の稜線が霧の奥へ幾重にも重なって流れ、朱の陽が湖面に揺れて映る

// 1D value noise / fbm for ridge silhouettes
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float n1(float x) {
    float i = floor(x), f = fract(x);
    float u = f * f * (3.0 - 2.0 * f);
    return mix(h1(i), h1(i + 1.0), u);
}
float ridge(float x, float seed) {
    float v = 0.0, a = 0.5, fr = 1.0;
    for (int k = 0; k < 5; k++) {
        float r = 1.0 - abs(n1(x * fr + seed * 17.3) * 2.0 - 1.0); // sharp peaks
        v += a * mix(n1(x * fr + seed * 31.7), r, 0.55);
        fr *= 2.03; a *= 0.5;
    }
    return v;
}
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float n2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), u.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), u.x), u.y);
}

const vec3 PAPER = vec3(0.961, 0.953, 0.929); // #F5F3ED
const vec3 INK   = vec3(0.090, 0.094, 0.098); // #171819
const vec3 SHU   = vec3(0.706, 0.278, 0.165); // #B4472A

// paint the landscape above the horizon at coordinate p (x scrolls, y up)
vec3 scene(vec2 p, float t, out float sunMask) {
    // paper sky, slightly warmer near the horizon
    vec3 col = mix(PAPER * vec3(1.0, 0.985, 0.96), PAPER, smoothstep(0.0, 0.7, p.y));

    // sun, slowly rising and sinking (loops every ~63s)
    float sy = 0.30 + 0.07 * sin(t * 0.1);
    vec2 sp = vec2(0.28, sy);
    float d = length(vec2(p.x - sp.x, p.y - sp.y));
    sunMask = smoothstep(0.105, 0.098, d);
    col = mix(col, mix(col, SHU, 0.18), smoothstep(0.35, 0.0, d)); // soft glow
    col = mix(col, SHU, sunMask);

    // ridges: far (light, misty) -> near (dark ink)
    const int L = 6;
    for (int i = 0; i < L; i++) {
        float fi = float(i) / float(L - 1);        // 0 far .. 1 near
        float speed = mix(0.008, 0.06, fi * fi);
        float sc = mix(1.6, 0.85, fi);
        float x = (p.x + t * speed) * sc * 2.2;
        float base = mix(0.30, 0.02, fi);
        float amp = mix(0.13, 0.26, fi);
        float hgt = base + amp * (ridge(x, float(i) + 1.0) - 0.35);
        float edge = 0.0025 + 0.004 * (1.0 - fi);
        float m = smoothstep(hgt + edge, hgt - edge, p.y);

        // ink tone: far layers dissolve into mist
        vec3 tone = mix(mix(PAPER, INK, 0.16), INK, pow(fi, 1.4) * 0.92);
        // dry-brush gradient: darker at the crest, washes out downward
        float wash = smoothstep(0.0, 0.18, hgt - p.y);
        float grain = n2(vec2(x * 9.0, p.y * 60.0));
        tone = mix(tone, mix(tone, PAPER, 0.45 - 0.3 * fi), wash * (0.6 + 0.4 * grain));
        col = mix(col, tone, m);

        // mist band at the foot of each layer
        float mist = exp(-max(p.y - (base - 0.02), 0.0) * 22.0) * smoothstep(base - 0.10, base - 0.02, p.y);
        float drift = n2(vec2(p.x * 2.0 + t * 0.03 * (1.0 + fi), float(i) * 3.1));
        col = mix(col, PAPER, mist * 0.55 * (0.6 + 0.4 * drift) * (1.0 - fi * 0.5));
    }
    return col;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float asp = iResolution.x / iResolution.y;
    vec2 p = vec2((uv.x - 0.5) * asp, uv.y);
    float t = iTime;

    float horizon = 0.30;
    vec3 col;
    float sun;
    if (p.y >= horizon) {
        col = scene(vec2(p.x, p.y - horizon), t, sun);
    } else {
        // lake: mirrored landscape with slow ripples
        float depth = horizon - p.y;
        float w = 1.0 / (depth + 0.04);                      // perspective: ripples tighten near the horizon
        float rip = n2(vec2(p.x * 3.0 * w * 0.12, w * 2.2 - t * 0.35)) - 0.5;
        rip += 0.5 * (n2(vec2(p.x * 7.0 * w * 0.12 + t * 0.05, w * 5.0 - t * 0.5)) - 0.5);
        vec2 q = vec2(p.x + rip * 0.02 * (0.2 + depth * 3.0), depth + rip * 0.006);
        col = scene(q, t, sun);
        // reflections soften into paper toward the viewer
        col = mix(col, PAPER, 0.22 + 0.38 * smoothstep(0.0, 0.3, depth));
        // shimmering vermilion path under the sun
        float sx = 0.28;
        float wid = 0.05 + depth * 0.35;
        float path = smoothstep(wid, 0.0, abs(p.x - sx + rip * 0.05));
        float glint = smoothstep(0.45, 0.85, n2(vec2(p.x * 30.0, w * 6.0 - t * 0.7)));
        col = mix(col, SHU, path * glint * 0.55 * smoothstep(0.0, 0.02, depth));
        // thin line where water meets land
        col = mix(col, INK, 0.25 * exp(-depth * 400.0));
    }

    // washi grain and soft vignette
    float g = n2(fragCoord * 0.7) * 0.6 + n2(fragCoord * 0.18) * 0.4;
    col *= 0.975 + 0.04 * g;
    vec2 v = uv - 0.5;
    col *= 1.0 - 0.18 * dot(v, v);

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
