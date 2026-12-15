// CUTPRESS shader 012 "Riso Swell" — ドット・ハーフトーン：墨と朱の二版刷りの網点が、うねりに合わせて膨らみ縮む
// 生成りの紙に、角度をずらした二つの網点版（墨・朱）を重ねたリソグラフ風の絵。
// 網点の大きさは、円を描いて巡るノイズ場から決まるので、約40秒でゆっくりループする。

const vec3 PAPER = vec3(0.961, 0.953, 0.929); // #F5F3ED
const vec3 SUMI  = vec3(0.090, 0.094, 0.098); // #171819
const vec3 SHU   = vec3(0.706, 0.278, 0.165); // #B4472A
const float TAU = 6.2831853;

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
    float s = 0.0, a = 0.5;
    mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 4; i++) {
        s += a * noise(p);
        p = r * p * 2.03 + 11.7;
        a *= 0.5;
    }
    return s;
}

// ループする濃淡場：時間は円周上を回るので周期的
float field(vec2 uv, float ph, float seed) {
    vec2 loop = 0.9 * vec2(cos(ph), sin(ph));
    vec2 q = uv * 1.9 + loop + seed;
    vec2 w = vec2(fbm(q + vec2(0.0, 3.1)), fbm(q + vec2(5.2, 1.3)));
    float v = fbm(q + 1.6 * w);
    // ゆるやかな斜めのうねりを足して、紙面に大きな流れをつくる
    v += 0.06 * sin(uv.x * 2.2 + uv.y * 1.4 + ph);
    return v;
}

// 網点一版ぶん：角度 ang、セル数 cells。戻り値はインクの被覆率
float halftone(vec2 uv, float ang, float cells, float tone, float px) {
    float c = cos(ang), s = sin(ang);
    vec2 g = mat2(c, -s, s, c) * uv * cells;
    vec2 cell = floor(g) + 0.5;
    vec2 f = g - cell;
    // セル中心で濃淡を取り直すと点の大きさが揃って印刷物らしくなる
    float r = sqrt(clamp(tone, 0.0, 1.0)) * 0.56;
    float d = length(f);
    float aa = px * cells * 1.2;
    return 1.0 - smoothstep(r - aa, r + aa, d);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float px = 1.0 / iResolution.y;
    float ph = TAU * iTime / 40.0;

    float cells = 34.0;

    // 一つの濃淡場 v から版を割り振る：濃い所は墨、その縁の中間帯は朱
    // 墨版：45度
    float a1 = 0.7853982;
    vec2 g1 = mat2(cos(a1), -sin(a1), sin(a1), cos(a1)) * uv * cells;
    vec2 c1 = mat2(cos(a1), sin(a1), -sin(a1), cos(a1)) * ((floor(g1) + 0.5) / cells);
    float v1 = field(c1, ph, 0.0);
    float t1 = smoothstep(0.52, 0.74, v1);
    float ink1 = halftone(uv, a1, cells, t1 * 0.9, px);

    // 朱版：15度、少し版ずれさせる
    float a2 = 0.2617994;
    vec2 off = vec2(0.004, -0.003) + 0.002 * vec2(sin(ph), cos(ph));
    vec2 u2 = uv + off;
    vec2 g2 = mat2(cos(a2), -sin(a2), sin(a2), cos(a2)) * u2 * cells;
    vec2 c2 = mat2(cos(a2), sin(a2), -sin(a2), cos(a2)) * ((floor(g2) + 0.5) / cells);
    float v2 = field(c2, ph, 0.0);
    float b = (v2 - 0.46) / 0.11;
    float t2 = exp(-b * b);
    float ink2 = halftone(u2, a2, cells, t2 * 0.85, px);

    // 減法混色風に重ねる（インクは紙の色を掛け算で沈める）
    vec3 col = PAPER;
    vec3 shuMul  = mix(vec3(1.0), SHU / PAPER, 0.92);
    vec3 sumiMul = mix(vec3(1.0), SUMI / PAPER, 0.88);
    col *= mix(vec3(1.0), shuMul, ink2);
    col *= mix(vec3(1.0), sumiMul, ink1);

    // 紙の繊維感と、わずかな周辺減光
    float grain = hash(fragCoord) - 0.5;
    col += grain * 0.018;
    col *= 1.0 - 0.12 * dot(uv * 0.8, uv * 0.8);

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
