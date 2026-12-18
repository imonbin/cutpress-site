// CUTPRESS shader 015 "Slow Star Trails" — 粒子・星空：北の空を巡る星の軌跡が、朱に染まる山の端の上をゆっくり回る

// 墨 / 生成り / 朱
const vec3 INK   = vec3(0.090, 0.094, 0.098);
const vec3 PAPER = vec3(0.961, 0.953, 0.929);
const vec3 VERM  = vec3(0.706, 0.278, 0.165);

const float TAU = 6.28318530718;

float hash11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// 1本の環（ring）上の星の軌跡。r: 極からの距離, a: 角度(0..TAU), id: 環の番号
vec3 trailRing(float id, float r, float a, float w, float t, float layer) {
    float h  = hash11(id * 1.37 + layer * 17.0);
    float h2 = hash11(id * 3.11 + layer * 5.0 + 0.7);
    float h3 = hash11(id * 7.77 + layer * 9.0 + 1.9);
    if (h2 < 0.25) return vec3(0.0);               // 星のない環もある

    float rc = (id + 0.5) * w;                      // 環の中心半径
    float dr = abs(r - rc);
    float width = w * (0.06 + 0.10 * h3);
    float core = exp(-dr * dr / (width * width));

    // 星は反時計回りにゆっくり回る（60秒で一周）
    float head = fract(h + t / 60.0) * TAU;
    float len  = (0.25 + 0.9 * h2) * 1.2;           // 軌跡の長さ（ラジアン）
    float back = mod(head - a, TAU);                // 頭から後ろへの角度
    float fade = back < len ? pow(1.0 - back / len, 1.6) : 0.0;
    // 頭の点は少し明るく
    float tip = exp(-back * back * 900.0 * rc * rc) * 0.8;

    float bright = (0.35 + 0.65 * h3 * h3) * (core * (fade + tip));
    // 色温度：青白〜生成り〜朱みの橙
    vec3 col = mix(vec3(0.70, 0.80, 1.00), PAPER, smoothstep(0.2, 0.6, h));
    col = mix(col, mix(PAPER, VERM, 0.55), smoothstep(0.75, 0.95, h));
    return col * bright;
}

vec3 trails(vec2 p, float t, float w, float layer) {
    float r = length(p);
    float a = mod(atan(p.y, p.x), TAU);
    float id = floor(r / w);
    vec3 c = vec3(0.0);
    for (int k = -1; k <= 1; k++) {
        float i = id + float(k);
        if (i < 0.0) continue;
        c += trailRing(i, r, a, w, t, layer);
    }
    return c * smoothstep(0.015, 0.07, r);
}

float hills(float x, float t) {
    float y = -0.30 + 0.06 * sin(x * 2.1 + 0.4) + 0.035 * sin(x * 5.3 + 1.7)
            + 0.012 * sin(x * 13.0 + 0.3);
    return y;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    // 空のグラデーション：上は墨の夜、下は朱の残照
    float g = clamp(uv.y * 1.4 + 0.55, 0.0, 1.0);
    vec3 night = mix(vec3(0.13, 0.15, 0.22), INK * 0.9, smoothstep(0.2, 1.0, g));
    vec3 glow  = mix(VERM, vec3(0.86, 0.58, 0.40), 0.35);
    vec3 sky = mix(glow * 0.85, night, smoothstep(0.0, 0.55, g));
    sky += 0.06 * vec3(0.95, 0.80, 0.65) * exp(-pow((uv.y + 0.25) * 4.0, 2.0));

    // 極（天の北極）は画面右上の少し外
    vec2 pole = vec2(0.32, 0.42);
    vec2 p = uv - pole;

    vec3 st = vec3(0.0);
    st += trails(p, t, 0.022, 0.0);
    st += 0.6 * trails(p * 1.0 + vec2(0.0), t, 0.0137, 1.0);
    st += 0.35 * trails(p, t, 0.0089, 2.0);

    // 地平線付近では星が霞む
    float haze = smoothstep(-0.32, 0.05, uv.y);
    vec3 col = sky + 1.3 * st * (0.25 + 0.75 * haze);

    // 細かい静止した星粒（瞬き）
    vec2 gp = fragCoord / iResolution.y * 220.0;
    vec2 gi = floor(gp);
    float s = hash21(gi);
    if (s > 0.985) {
        float tw = 0.6 + 0.4 * sin(t * (0.6 + 2.0 * hash21(gi + 3.0)) + s * 40.0);
        float d = length(fract(gp) - 0.5);
        col += PAPER * smoothstep(0.35, 0.0, d) * 0.25 * tw * haze;
    }

    // 山の稜線（墨のシルエット、手前に薄い一層）
    float aa = 1.5 / iResolution.y;
    float h1 = hills(uv.x * 0.8 + 1.3, t) + 0.03;
    float h2 = hills(uv.x + 4.0, t) - 0.07;
    vec3 far = mix(INK, glow, 0.18);
    col = mix(col, far, smoothstep(aa, -aa, uv.y - h1));
    col = mix(col, INK * 0.85, smoothstep(aa, -aa, uv.y - h2));

    // 周辺減光と軽いトーン
    col *= 1.0 - 0.25 * dot(uv * 0.8, uv * 0.8);
    col = 1.0 - exp(-col * 1.25);
    col = pow(col, vec3(0.95));

    fragColor = vec4(col, 1.0);
}
