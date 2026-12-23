// CUTPRESS shader 020 "Hemp Leaf Bloom" — 和柄：生成りの紙に麻の葉文様が中心から波のように芽吹き、朱の葉脈がゆっくり広がっては還る
// 生成り #F5F3ED / 墨 #171819 / 朱 #B4472A

const vec3 KINARI = vec3(0.961, 0.953, 0.929);
const vec3 SUMI   = vec3(0.090, 0.094, 0.098);
const vec3 SHU    = vec3(0.706, 0.278, 0.165);
const float PERIOD = 12.0;
const float SQ3 = 1.7320508;

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float seg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return length(pa - ba * h);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float T = iTime;
    float scale = 5.0;
    float px = scale / iResolution.y;

    // 格子1つ分を1周期でゆっくり横へ流す（継ぎ目なくループ）
    vec2 pan = vec2(T / PERIOD, 0.0);
    vec2 p = uv * scale + pan;

    // 三角格子の座標へ
    vec2 A = vec2(1.0, 0.0), B = vec2(0.5, 0.5 * SQ3);
    float v = p.y / B.y;
    float u = p.x - v * B.x;
    vec2 ij = floor(vec2(u, v));
    vec2 f = vec2(u, v) - ij;

    vec2 v0, v1, v2;
    bool up = f.x + f.y < 1.0;
    if (up) {
        v0 = ij.x * A + ij.y * B;
        v1 = v0 + A;
        v2 = v0 + B;
    } else {
        v0 = (ij.x + 1.0) * A + (ij.y + 1.0) * B;
        v1 = v0 - A;
        v2 = v0 - B;
    }
    vec2 c = (v0 + v1 + v2) / 3.0;

    // 中心からの波：三角ごとの重心の画面上の距離で位相を決める
    vec2 cScr = (c - pan) / scale;
    float d = length(cScr);
    float ph = fract(T / PERIOD - d * 1.6);
    float w = 0.5 - 0.5 * cos(6.2831853 * ph);
    float g = mix(0.18, 1.0, smoothstep(0.05, 0.95, w));   // 葉脈の伸び
    float crest = smoothstep(0.7, 1.0, w);                  // 波頭

    // 輪郭（三角格子の辺）
    float dE = min(seg(p, v0, v1), min(seg(p, v1, v2), seg(p, v2, v0)));
    // 葉脈：頂点から重心へ g だけ伸びる
    float dS = min(seg(p, v0, mix(v0, c, g)),
               min(seg(p, v1, mix(v1, c, g)), seg(p, v2, mix(v2, c, g))));

    // 紙（時間で変わらない粒子でちらつかせない）
    vec3 col = KINARI;
    float grain = hash(floor(fragCoord * 0.5));
    col *= 0.985 + 0.02 * grain;
    col *= 1.0 - 0.10 * smoothstep(0.35, 1.05, length(uv));

    // 波頭の三角を朱でうっすら染める（上向き・下向きで濃さを変えて葉の陰影に）
    float fillA = crest * (up ? 0.16 : 0.10);
    col = mix(col, mix(KINARI, SHU, 0.55), fillA);

    // 辺は薄い墨
    float eLine = 1.0 - smoothstep(0.010, 0.010 + 1.5 * px, dE);
    col = mix(col, SUMI, eLine * 0.38);

    // 葉脈は墨→波頭で朱へ
    float sw = mix(0.012, 0.020, crest);
    float sLine = 1.0 - smoothstep(sw, sw + 1.5 * px, dS);
    vec3 vein = mix(SUMI, SHU, crest);
    col = mix(col, vein, sLine * mix(0.78, 0.95, crest));

    // 重心に小さな点（葉が閉じきった所だけ）
    float dot0 = 1.0 - smoothstep(0.03, 0.03 + 1.5 * px, length(p - c));
    col = mix(col, SHU, dot0 * smoothstep(0.92, 1.0, g) * 0.9);

    fragColor = vec4(col, 1.0);
}
