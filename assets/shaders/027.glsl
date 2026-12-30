// CUTPRESS shader 027 "Harmonograph" — ハーモノグラフ：生成りの紙の上で、振り子の描く墨の線がゆっくり位相を変えて重なり、朱のペン先が渦の中心へと巡る
// Shadertoy-compatible. Uniforms: iResolution, iTime.

const vec3 PAPER = vec3(0.961, 0.953, 0.929);
const vec3 INK   = vec3(0.090, 0.094, 0.098);
const vec3 SHU   = vec3(0.706, 0.278, 0.165);

#define SEG 520
#define TMAX 58.0

const float DAMP = 0.024;
const vec4 FREQ = vec4(1.0, 2.01, 1.105, 2.0); // x1, x2, y1, y2

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// complex multiply: advances a phasor by one step
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }

// two damped pendulums driving the pen (closed form, used for the pen tip)
vec2 pen(float t, float ph) {
    float d = exp(-DAMP * t);
    float x = sin(FREQ.x * t + ph) * 0.40 + sin(FREQ.y * t + 1.1) * 0.05;
    float y = sin(FREQ.z * t + 0.3) * 0.38 + sin(FREQ.w * t + 2.2 - ph) * 0.05;
    return vec2(x, y) * d;
}

float segDist(vec2 p, vec2 a, vec2 b, out float h) {
    vec2 pa = p - a, ba = b - a;
    h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return length(pa - ba * h);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float px = 1.0 / iResolution.y;

    // slow looping phase (one cycle ≈ 63 s)
    float ph = 1.2 + 0.9 * sin(iTime * 0.1);
    // pen head travels along the curve, looping every 30 s
    float head = fract(iTime / 30.0) * TMAX;

    float dInk = 1e3, tInk = 0.0;
    float dShu = 1e3;
    float dt = TMAX / float(SEG);
    // phasors (cos, sin) for each oscillator, and their per-step rotations
    vec2 z1 = vec2(cos(ph), sin(ph)),               r1 = vec2(cos(FREQ.x * dt), sin(FREQ.x * dt));
    vec2 z2 = vec2(cos(1.1), sin(1.1)),             r2 = vec2(cos(FREQ.y * dt), sin(FREQ.y * dt));
    vec2 z3 = vec2(cos(0.3), sin(0.3)),             r3 = vec2(cos(FREQ.z * dt), sin(FREQ.z * dt));
    vec2 z4 = vec2(cos(2.2 - ph), sin(2.2 - ph)),   r4 = vec2(cos(FREQ.w * dt), sin(FREQ.w * dt));
    float damp = 1.0, kd = exp(-DAMP * dt);
    vec2 a = vec2(z1.y * 0.40 + z2.y * 0.05, z3.y * 0.38 + z4.y * 0.05);
    for (int i = 1; i <= SEG; i++) {
        z1 = cmul(z1, r1); z2 = cmul(z2, r2); z3 = cmul(z3, r3); z4 = cmul(z4, r4);
        damp *= kd;
        float t = dt * float(i);
        vec2 b = vec2(z1.y * 0.40 + z2.y * 0.05, z3.y * 0.38 + z4.y * 0.05) * damp;
        float h;
        float d = segDist(uv, a, b, h);
        if (d < dInk) { dInk = d; tInk = t; }
        // vermilion trail just behind the pen head
        float tm = t - dt * (1.0 - h);
        float lag = head - tm;
        if (lag > 0.0 && lag < 4.0) dShu = min(dShu, d + lag * 0.0012);
        a = b;
    }

    // paper with faint static fibre grain and vignette
    float g = hash21(floor(fragCoord * 0.5)) * 0.025 + hash21(floor(fragCoord / 7.0)) * 0.012;
    vec3 col = PAPER - g;
    col *= 1.0 - 0.18 * dot(uv * 0.8, uv * 0.8);

    // ink line: thicker and darker at the start, finer as the swing decays
    float w = mix(1.1, 0.6, tInk / TMAX) * px;
    float ink = 1.0 - smoothstep(w, w + 1.5 * px, dInk);
    float bleed = exp(-dInk / (6.0 * px)) * 0.10;
    float density = mix(0.92, 0.55, tInk / TMAX);
    col = mix(col, INK, clamp(ink * density + bleed, 0.0, 1.0));

    // vermilion pen trail and soft glow
    float shu = 1.0 - smoothstep(2.2 * px, 3.8 * px, dShu);
    col = mix(col, SHU, shu * 0.95);
    col = mix(col, SHU, exp(-dShu / (14.0 * px)) * 0.18);

    // pen tip
    vec2 tip = pen(head, ph);
    float dp = length(uv - tip);
    col = mix(col, SHU, 1.0 - smoothstep(4.0 * px, 5.5 * px, dp));
    col = mix(col, INK, 1.0 - smoothstep(1.5 * px, 2.5 * px, dp));

    fragColor = vec4(col, 1.0);
}
