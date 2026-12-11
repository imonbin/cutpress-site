// CUTPRESS shader 009 "Quiet Aurora" — オーロラ：雪の稜線の上でゆっくり揺れる光のカーテン
// Shadertoy 互換 / GLSL ES 3.0

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x),
               mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = m * p; a *= 0.5; }
    return s;
}

// one curtain layer: a wavy horizontal band with vertical rays
float curtain(vec2 uv, float t, float seed) {
    float x = uv.x * 1.3 + seed;
    float center = 0.58 + 0.12 * sin(x * 1.7 + t * 0.35 + seed)
                        + 0.06 * sin(x * 3.9 - t * 0.27)
                        + 0.10 * (fbm(vec2(x * 0.8, t * 0.08 + seed)) - 0.5);
    float d = uv.y - center;
    // sharp lower edge, long soft fade upward
    float band = smoothstep(-0.06, 0.0, d) * (exp(-max(d, 0.0) * 4.0) + 0.9 * exp(-max(d, 0.0) * 30.0));
    // vertical rays
    float rays = fbm(vec2(x * 9.0, t * 0.25 + seed * 3.0));
    rays = 0.35 + 0.9 * pow(rays, 2.2);
    return band * rays;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    // night sky gradient (ink -> deep teal)
    vec3 col = mix(vec3(0.035, 0.06, 0.08), vec3(0.012, 0.016, 0.03), uv.y);

    // stars
    vec2 sg = fragCoord / iResolution.y * 140.0;
    vec2 id = floor(sg);
    float h = hash12(id);
    if (h > 0.965) {
        vec2 o = vec2(hash12(id + 7.1), hash12(id + 3.7)) - 0.5;
        float d = length(fract(sg) - 0.5 - o * 0.6);
        float tw = 0.6 + 0.4 * sin(t * (1.0 + h * 3.0) + h * 60.0);
        col += vec3(0.85, 0.88, 0.95) * smoothstep(0.12, 0.0, d) * tw * smoothstep(0.25, 0.6, uv.y);
    }

    // aurora layers
    vec2 ap = vec2(p.x, uv.y);
    float a1 = curtain(ap, t, 0.0);
    float a2 = curtain(ap * vec2(0.8, 1.0) + vec2(0.0, 0.10), t * 0.8, 4.2);
    float a3 = curtain(ap * vec2(1.2, 1.0) - vec2(0.0, 0.06), t * 1.1, 9.7);
    vec3 green = vec3(0.30, 0.95, 0.62);
    vec3 teal  = vec3(0.20, 0.65, 0.75);
    vec3 rose  = vec3(0.85, 0.38, 0.30); // a touch of vermilion at the top
    vec3 aur = green * a1 * 0.9 + teal * a2 * 0.6 + green * a3 * 0.45;
    // tops blush toward vermilion
    float top = smoothstep(0.55, 0.9, uv.y);
    aur += rose * (a1 + a2) * top * 0.35;
    col += aur * 0.85;

    // ridgeline mountains
    float rx = p.x * 3.2 + 3.0;
    float ridge = 0.16 + 0.16 * pow(1.0 - abs(2.0 * vnoise(vec2(rx, 1.0)) - 1.0), 1.5)
                + 0.03 * vnoise(vec2(rx * 6.0, 5.0)) + 0.008 * vnoise(vec2(rx * 25.0, 9.0));
    float ridge2 = 0.13 + 0.05 * fbm(vec2(p.x * 3.5 + 10.0, 2.0)) + 0.005 * vnoise(vec2(p.x * 60.0, 4.0));
    float glow = (a1 + a2) * 0.25;
    vec3 snow = mix(vec3(0.03, 0.04, 0.05), vec3(0.12, 0.16, 0.18) + green * glow * 0.5,
                    smoothstep(ridge - 0.06, ridge, uv.y) * 0.8);
    vec3 snow2 = vec3(0.018, 0.02, 0.025) + green * glow * 0.08;
    col = mix(col, snow, smoothstep(0.003, -0.003, uv.y - ridge));
    col = mix(col, snow2, smoothstep(0.003, -0.003, uv.y - ridge2));

    // gentle tone + vignette
    col = 1.0 - exp(-col * 1.6);
    col *= 0.75 + 0.25 * smoothstep(1.2, 0.3, length(p));
    col = pow(col, vec3(0.95));
    fragColor = vec4(col, 1.0);
}
