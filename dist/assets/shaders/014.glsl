// CUTPRESS shader 014 "Breathing Stripes" — オプアート：墨と生成りの縞が、見えない球に押されてゆっくりふくらみ、朱の一筋が波に乗る

// 生成り / 墨 / 朱
const vec3 PAPER = vec3(0.961, 0.953, 0.929);
const vec3 INK   = vec3(0.090, 0.094, 0.098);
const vec3 VERM  = vec3(0.706, 0.278, 0.165);

const float TAU = 6.28318530718;

// 縞の位相を歪める「ふくらみ」：ゆっくり動く2つの見えない球
float bulge(vec2 p, vec2 c, float r) {
    float d = length(p - c);
    return r * r / (d * d + r * r);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime * TAU / 24.0;   // 24秒で一巡

    // 球の位置（リサージュでゆっくりループ）
    vec2 c1 = vec2(0.42 * sin(t), 0.22 * sin(2.0 * t + 0.6));
    vec2 c2 = vec2(-0.38 * cos(t + 1.3), -0.18 * cos(2.0 * t));
    float b = bulge(uv, c1, 0.30) * (0.85 + 0.15 * sin(t * 2.0))
            - 0.7 * bulge(uv, c2, 0.24);

    // 横方向に流れる大きなうねり
    float wave = 0.06 * sin(uv.y * 3.2 + t) + 0.03 * sin(uv.y * 7.0 - 2.0 * t);

    // 縞の座標：球の中心から外へ押し広げるレンズ（連続な変位）
    float k1 = bulge(uv, c1, 0.30), k2 = bulge(uv, c2, 0.24);
    float x = uv.x + wave - 0.55 * (uv.x - c1.x) * k1 + 0.45 * (uv.x - c2.x) * k2;
    float freq = 26.0;
    float s = x * freq;

    // 縞の太さもふくらみに合わせて変える（ふくらみで生成りが太く、くぼみで墨が太く）
    float v = 0.5 + 0.5 * cos(TAU * s);
    float th = 0.5 - 0.35 * clamp(b, -1.0, 1.0);
    float aa = fwidth(v) * 0.9 + 1e-4;
    float stripe = smoothstep(th - aa, th + aa, v);

    vec3 col = mix(INK, PAPER, stripe);

    // 朱の一筋：ある一本の縞だけが朱になる。その縞番号は時間でゆっくり移る
    float idx = floor(s);
    float target = 6.0 * sin(t);   // 連続に動かし、隣の縞へは溶けるように渡す
    float isRed = clamp(1.0 - abs(idx - target), 0.0, 1.0);
    col = mix(col, mix(VERM, PAPER, stripe), isRed);

    // ふくらみの頂点に紙のようなやわらかい光、周辺は少し落とす
    col *= 0.94 + 0.08 * clamp(b, 0.0, 1.0);
    col *= 1.0 - 0.18 * dot(uv * 0.8, uv * 0.8);

    // ごく薄い紙の粒
    float g = fract(sin(dot(floor(fragCoord), vec2(12.9898, 78.233))) * 43758.5453);
    col += (g - 0.5) * 0.015;

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
