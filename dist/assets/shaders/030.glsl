// CUTPRESS shader 030 "Golden Seeds" — 葉序：黄金角で並んだ墨の種がひまわりのようにゆっくり回り、朱の螺旋が外へ外へと巡っていく

// 葉序（フィロタキシス）。n 番目の種を 半径 c*sqrt(n)、角度 n*黄金角 に置くと、
// ひまわりの種のような螺旋が現れる。画素ごとに「同じくらいの半径の種」だけを調べて最寄りを探す。
// 朱の色は 21 本の螺旋（斜列）に沿って 24 秒で一周し、種の大きさは内から外へ呼吸する。

#define PI 3.14159265
#define GA 2.39996323   // 黄金角（ラジアン）
#define T  24.0         // ループ周期（秒）

const vec3 PAPER = vec3(0.961, 0.953, 0.929); // #F5F3ED
const vec3 INK   = vec3(0.090, 0.094, 0.098); // #171819
const vec3 SHU   = vec3(0.706, 0.278, 0.165); // #B4472A

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void mainImage(out vec4 fragColor, in vec2 fragCoord)
{
    vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float ph = 2.0 * PI * mod(iTime, T) / T;     // 0..2π のループ位相
    float rot = iTime * 2.0 * PI / 144.0;          // ごくゆっくりの回転

    const float c = 0.040;
    float r = length(p);
    float a = atan(p.y, p.x) - rot;

    float n0 = (r / c) * (r / c);
    float span = min(2.2 * sqrt(n0) + 4.0, 44.0);
    int lo = int(max(n0 - span, 1.0));
    int hi = int(n0 + span);

    float best = 1e9, bestN = 0.0;
    vec2 bestD = vec2(0.0);
    for (int i = 0; i < 90; i++) {
        int n = lo + i;
        if (n > hi) break;
        float fn = float(n);
        float rr = c * sqrt(fn);
        float th = fn * GA;
        vec2 q = rr * vec2(cos(th), sin(th));
        vec2 pp = r * vec2(cos(a), sin(a));
        vec2 d = pp - q;
        float dd = dot(d, d);
        if (dd < best) { best = dd; bestN = fn; bestD = d; }
    }
    float dist = sqrt(best);
    float sr = sqrt(bestN);                  // 種の「半径方向の番地」

    // 呼吸：内から外へ広がる波で種の大きさが変わる
    float breath = 0.5 + 0.5 * sin(ph * 2.0 - sr * 0.55);
    float size = c * (0.34 + 0.12 * breath) * smoothstep(0.0, 3.0, sr + 0.5) * (0.85 + 0.35 * smoothstep(0.0, 0.8, r));

    // 朱の螺旋：21 本の斜列に沿って色が巡る
    float arm = 0.5 + 0.5 * cos(2.0 * PI * bestN / 21.0 - ph);
    arm = pow(arm, 8.0);
    float outward = 0.5 + 0.5 * cos(sr * 0.5 - ph * 2.0);
    float shuAmt = smoothstep(0.3, 0.6, arm * (0.25 + 0.75 * outward));

    vec3 seedCol = mix(INK, SHU, shuAmt);
    // 中心ほどやや淡く、墨がにじんだように
    seedCol = mix(seedCol, mix(INK, PAPER, 0.35), smoothstep(6.0, 0.0, sr) * 0.5);

    // 紙
    vec3 col = PAPER;
    col *= 0.97 + 0.03 * hash(floor(fragCoord * 0.5));
    col = mix(col, col * 0.9, smoothstep(0.35, 1.1, r));

    // 影（右下へ少しずらした柔らかい影）
    vec2 sd = bestD - vec2(0.004, -0.004);
    float sh = smoothstep(size + 0.006, size - 0.002, length(sd));
    col = mix(col, col * 0.82, sh * 0.5);

    // 種本体＋ほのかな立体感
    float aa = 1.5 / iResolution.y;
    float disc = smoothstep(size + aa, size - aa, dist);
    float hl = smoothstep(size * 0.9, 0.0, length(bestD + vec2(size * 0.35, -size * 0.35)));
    vec3 seed = seedCol + hl * 0.12 * (PAPER - seedCol);
    col = mix(col, seed, disc);

    // 種のまわりの細い輪
    float ring = smoothstep(aa * 1.2, 0.0, abs(dist - size - 0.004)) * 0.10 * shuAmt;
    col = mix(col, SHU, ring);

    fragColor = vec4(col, 1.0);
}
