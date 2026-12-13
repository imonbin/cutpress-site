// CUTPRESS shader 011 "Ink Interference" — 干渉縞：漂う三つの波源が紙の上に描く墨と朱の干渉縞
// Shadertoy compatible. No textures.

const vec3 PAPER = vec3(0.961, 0.953, 0.929);
const vec3 INK   = vec3(0.090, 0.094, 0.098);
const vec3 SHU   = vec3(0.706, 0.278, 0.165);

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// slow looping source paths (period ~ 62.8s)
vec2 src(int i, float t) {
    float a = t * 0.1;
    if (i == 0) return vec2(-0.55 + 0.18 * sin(a),       0.18 * cos(a * 2.0));
    if (i == 1) return vec2( 0.50 + 0.15 * cos(a + 1.3), -0.20 + 0.16 * sin(a * 2.0 + 0.4));
    return          vec2( 0.05 + 0.22 * sin(a * 2.0 + 2.1), 0.42 + 0.10 * cos(a + 0.7));
}

float field(vec2 p, float t) {
    float f = 0.0;
    for (int i = 0; i < 3; i++) {
        float d = length(p - src(i, t));
        f += sin(d * 34.0 - t * 1.2) / (1.0 + d * 1.6);
    }
    return f;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    float f = field(uv, t);

    // contour lines of the summed field
    float levels = 3.2;
    float g = f * levels;
    float w = fwidth(g);
    float band = abs(fract(g) - 0.5);
    float line = smoothstep(0.5 - w * 1.4, 0.5 - w * 0.3, band);
    // finer lines get lighter, crest lines (strong constructive) heavier
    float crest = smoothstep(0.9, 1.9, abs(f));

    vec3 col = PAPER;
    // soft warm wash where waves reinforce
    col = mix(col, mix(PAPER, SHU, 0.55), smoothstep(0.6, 1.8, f) * 0.6);
    // cool grey wash in troughs
    col = mix(col, mix(PAPER, INK, 0.18), smoothstep(0.6, 1.8, -f) * 0.6);

    vec3 lineCol = mix(INK, SHU, smoothstep(0.8, 1.8, f));
    col = mix(col, lineCol, line * mix(0.35, 0.9, crest));

    // source dots
    for (int i = 0; i < 3; i++) {
        float d = length(uv - src(i, t));
        col = mix(col, SHU, 1.0 - smoothstep(0.010, 0.014, d));
        col = mix(col, INK, (1.0 - smoothstep(0.0015, 0.004, abs(d - 0.028))) * 0.7);
    }

    // paper grain (static) and vignette
    float n = hash(floor(fragCoord)) - 0.5;
    col += n * 0.025;
    vec2 q = fragCoord / iResolution.xy;
    col *= 0.88 + 0.12 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.25);

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
