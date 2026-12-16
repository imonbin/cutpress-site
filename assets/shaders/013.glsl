// CUTPRESS shader 013 "Slow Contours" — 等高線：生成りの紙の上で、墨の等高線と朱の一本がゆっくり形を変える地図
// Shadertoy-compatible. No textures.

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = r * p * 2.03 + 11.7;
        a *= 0.5;
    }
    return v;
}

// terrain height, looping drift on a circle (period ~ 2*PI/0.05 s)
float height(vec2 p, float t) {
    vec2 drift = 0.6 * vec2(cos(t * 0.05), sin(t * 0.05));
    vec2 q = p + drift;
    vec2 w = vec2(fbm(q * 0.9 + 3.1), fbm(q * 0.9 - 7.4));
    float h = fbm(q + 0.8 * w);
    // a gentle summit near the centre
    h += 0.25 * exp(-dot(p, p) * 0.6);
    return h;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;
    vec2 p = uv * 1.7;

    float h = height(p, t);

    // screen-space derivative for constant-width lines
    float e = 1.5 / iResolution.y * 1.7;
    float hx = height(p + vec2(e, 0.0), t);
    float hy = height(p + vec2(0.0, e), t);
    vec2 g = vec2(hx - h, hy - h) / e;
    float gl = max(length(g), 1e-3);

    const float N = 18.0;           // contour levels
    float lv = h * N;
    float d = abs(fract(lv - 0.5) - 0.5) / (gl * N); // distance to nearest line (in p units)
    float px = d / (e / 1.5);       // in pixels

    float idx = floor(lv + 0.5);
    bool major = mod(idx, 5.0) < 0.5;
    float w = major ? 1.3 : 0.6;
    float line = 1.0 - smoothstep(w, w + 1.0, px);

    // the vermilion line slowly climbs through the levels
    float ph = t / 8.0;
    float redLevel = 7.0 + mod(floor(ph), 6.0);
    float fade = smoothstep(0.0, 0.25, fract(ph)) * smoothstep(1.0, 0.75, fract(ph));
    bool isRed = abs(idx - redLevel) < 0.5;
    float redLine = isRed ? fade * (1.0 - smoothstep(1.4, 2.6, px)) : 0.0;

    vec3 paper = vec3(0.961, 0.953, 0.929);   // #F5F3ED
    vec3 ink   = vec3(0.090, 0.094, 0.098);   // #171819
    vec3 shu   = vec3(0.706, 0.278, 0.165);   // #B4472A

    // soft hypsometric wash
    float band = idx / N;
    vec3 col = paper * (1.0 - 0.05 * smoothstep(0.3, 0.9, band));
    col = mix(col, mix(paper, shu, 0.18), 0.35 * smoothstep(0.62, 0.95, h));

    // hillshade from the gradient (very subtle)
    float shade = dot(normalize(vec3(-g, 6.0)), normalize(vec3(-0.6, 0.7, 0.6)));
    col *= 0.94 + 0.08 * shade;

    // paper grain
    col *= 0.985 + 0.03 * hash(fragCoord);

    col = mix(col, ink, line * (major ? 0.85 : 0.55));
    col = mix(col, shu, redLine);

    // vignette
    float vg = smoothstep(1.4, 0.3, length(uv));
    col *= 0.9 + 0.1 * vg;

    fragColor = vec4(col, 1.0);
}
