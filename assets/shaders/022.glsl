// CUTPRESS shader 022 "Suminagashi" — 墨流し：生成りの水面に落とした墨の輪が、ゆるやかな流れに引かれて広がり、朱の一輪が混じってたゆたう

// 墨流し（水面に墨を落として輪を描き、流れで揺らす和の染め技法）を模した 2D シェーダー。

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = r * p * 2.0 + 3.1;
        a *= 0.5;
    }
    return v;
}

float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime * 0.12;

    // ゆるやかな水の流れ（周期的な渦＋ノイズ）
    vec2 p = uv;
    float sw = 0.10;
    p += sw * vec2(sin(p.y * 3.1 + t * 2.0), sin(p.x * 2.7 - t * 1.6));
    p += 0.09 * vec2(fbm(p * 1.6 + vec2(t, 0.0)) - 0.5, fbm(p * 1.6 + vec2(4.0, -t)) - 0.5) * 2.0;
    // 中心のまわりを少しずつ撫でる、ゆっくりした回転
    float ang = 0.35 * sin(t * 0.8) * exp(-dot(uv, uv) * 2.0);
    p = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p;

    // 墨を落とした三つの点（ゆっくり漂う）
    vec2 c1 = vec2(-0.32, 0.10) + 0.05 * vec2(sin(t * 0.7), cos(t * 0.9));
    vec2 c2 = vec2(0.30, -0.08) + 0.05 * vec2(cos(t * 0.6), sin(t * 0.8));
    vec2 c3 = vec2(0.05, 0.34) + 0.04 * vec2(sin(t * 0.5 + 1.0), cos(t * 0.7));
    float d1 = length(p - c1);
    float d2 = length(p - c2);
    float d3 = length(p - c3);
    float d = smin(smin(d1, d2, 0.18), d3, 0.18);

    // 外へ広がっていく同心の輪
    float freq = 16.0;
    float phase = d * freq - iTime * 0.35;
    float ringId = floor(phase);
    float f = fract(phase);
    float fw = fwidth(phase) * 1.2;
    float w = 0.11 + 0.09 * hash(vec2(ringId, 7.0));
    float line = smoothstep(0.5 - w - fw, 0.5 - w + fw, f) * (1.0 - smoothstep(0.5 + w - fw, 0.5 + w + fw, f));

    // 墨の濃さは輪ごとに少しずつ違う（にじみ）
    float inkAmt = 0.55 + 0.45 * hash(vec2(ringId, 3.0));
    float bleed = fbm(p * 9.0 + ringId) * 0.35;
    inkAmt *= 1.0 - bleed;

    vec3 paper = vec3(0.961, 0.953, 0.929);   // #F5F3ED
    vec3 sumi  = vec3(0.090, 0.094, 0.098);   // #171819
    vec3 shu   = vec3(0.706, 0.278, 0.165);   // #B4472A
    vec3 aiGray = vec3(0.32, 0.36, 0.40);

    // 輪の色：多くは墨、ときどき薄墨、まれに朱
    float sel = hash(vec2(ringId, 11.0));
    vec3 ink = sumi;
    if (sel > 0.62) ink = aiGray;
    if (mod(ringId, 9.0) == 4.0) ink = shu;

    // 紙のむら
    float grain = fbm(uv * 40.0) * 0.04 + noise(fragCoord * 0.7) * 0.025;
    vec3 base = paper - grain;
    // 中心ほど水がうっすら溜まった感じ
    base *= 1.0 - 0.06 * smoothstep(0.0, 0.8, length(uv));

    // 落とした点の付近は輪が密になりすぎるので淡くする
    float center = smoothstep(0.02, 0.12, d);
    vec3 col = mix(base, ink, line * inkAmt * 0.85 * center);

    // 周辺減光
    vec2 q = fragCoord / iResolution.xy;
    col *= 0.88 + 0.12 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.25);

    fragColor = vec4(col, 1.0);
}
