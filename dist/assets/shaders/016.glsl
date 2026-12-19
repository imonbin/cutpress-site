// CUTPRESS shader 016 "Turing Garden" — 反応拡散風：生成りの紙の上で、墨の迷路模様が朱の斑点へとゆっくりほどけては結び直る
// 多方向の波を重ねて閾値で切り、反応拡散（チューリング模様）風の迷路と斑点を作る。
// 低周波のバイアス場で「縞の領域」と「斑点の領域」がゆっくり入れ替わる。

const float PI = 3.14159265;
const int N = 14;

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i), b = hash(i + vec2(1, 0));
    float c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 同じ波長で向きの違う波の重ね合わせ（等方的な迷路のもと）
float field(vec2 p, float t) {
    float s = 0.0;
    for (int i = 0; i < N; i++) {
        float fi = float(i);
        float a = fi * PI / float(N) + 0.07 * sin(t * 0.21 + fi * 1.7);
        vec2 d = vec2(cos(a), sin(a));
        float ph = fi * 2.399 + 1.3 * sin(t * 0.17 + fi * 0.93);
        s += cos(dot(p, d) * 26.0 + ph);
    }
    return s / sqrt(float(N));
}

// 斑点と迷路を分けるゆっくりしたバイアス
float bias(vec2 p, float t) {
    vec2 q = p * 0.9 + vec2(0.35 * sin(t * 0.11), 0.35 * cos(t * 0.09));
    float n = vnoise(q * 1.3) * 0.65 + vnoise(q * 2.7 + 5.1) * 0.35;
    return (n - 0.5) * 2.6 + 0.15 * sin(t * 0.25);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    // ほんの少し場をゆがめて有機的に
    vec2 p = uv * 2.2;
    p += 0.06 * vec2(vnoise(p * 1.5 + t * 0.05), vnoise(p * 1.5 - 3.7 - t * 0.04)) - 0.03;

    float b = bias(p, t);
    float s = field(p, t);
    float v = s + b;

    // 擬似的な陰影（エンボス）
    vec2 e = vec2(0.003, 0.0);
    float vx = field(p + e.xy, t) + b;
    float vy = field(p + e.yx, t) + b;
    vec3 nrm = normalize(vec3(-(vx - v) / e.x, -(vy - v) / e.x, 22.0));
    float lit = dot(nrm, normalize(vec3(-0.5, 0.6, 0.65)));

    float aa = fwidth(v) * 1.0 + 0.012;
    float ink = smoothstep(-aa, aa, v);

    vec3 paper = vec3(0.961, 0.953, 0.929);   // #F5F3ED
    vec3 sumi  = vec3(0.090, 0.094, 0.098);   // #171819
    vec3 shu   = vec3(0.706, 0.278, 0.165);   // #B4472A

    // バイアスが負のところ（墨が斑点に切れる領域）は朱に寄せる
    float warm = smoothstep(-0.15, -0.6, b);
    vec3 pig = mix(sumi, shu, warm);
    pig = mix(pig, sumi * 1.4, 0.15 * (1.0 - warm));

    // 紙の地紋と、墨のにじみの縁
    float grain = vnoise(fragCoord * 0.45) * 0.5 + vnoise(fragCoord * 0.11) * 0.5;
    vec3 bg = paper * (0.97 + 0.04 * grain);
    float edge = smoothstep(aa * 4.0, 0.0, abs(v)) * 0.12;

    vec3 col = mix(bg, pig * (0.94 + 0.1 * lit), ink);
    col = mix(col, pig, edge * (1.0 - ink));

    // 周辺をほんのり落とす
    float vig = smoothstep(1.25, 0.35, length(uv));
    col *= 0.9 + 0.1 * vig;

    fragColor = vec4(col, 1.0);
}
