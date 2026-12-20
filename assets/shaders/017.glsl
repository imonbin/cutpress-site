// CUTPRESS shader 017 "Folding Squares" — 幾何アニメ：入れ子の正方形が内側から順に四分の一回転し、朱の一枚が波のように通り抜ける
// 生成り #F5F3ED の紙に墨 #171819 の線、朱 #B4472A をひとつ。12秒で一巡するループ。

const vec3 PAPER = vec3(0.961, 0.953, 0.929);
const vec3 INK   = vec3(0.090, 0.094, 0.098);
const vec3 SHU   = vec3(0.706, 0.278, 0.165);
const float PI = 3.14159265;
const float N = 16.0;      // 正方形の数
const float LOOP = 12.0;   // 一巡の秒数

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float sdRoundBox(vec2 p, float b, float r) {
    vec2 q = abs(p) - vec2(b - r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float px = 1.5 / iResolution.y;
    float t = mod(iTime, LOOP) / LOOP;          // 0..1

    vec3 col = PAPER;
    // 紙の繊維とうっすらした周辺減光
    col *= 0.985 + 0.015 * hash(floor(fragCoord * 0.7));
    col *= 1.0 - 0.10 * dot(uv, uv);

    float shuIdx = floor(t * N); // 朱の一枚が内から外へ一段ずつ移る

    float lineAcc = 0.0;
    float shadow = 0.0;
    vec3 shuCol = vec3(0.0);
    float shuMask = 0.0;

    for (float i = 0.0; i < N; i += 1.0) {
        float k = i / (N - 1.0);
        float size = mix(0.035, 0.43, k);
        // 内側から順に遅れて回り、一巡で合計 PI/2 回転 → 見た目は元に戻る
        float ph = ease(t * 1.6 - k * 0.6);
        float ang = ph * PI * 0.5 + k * 0.18 * sin(2.0 * PI * t);
        vec2 p = rot(ang) * uv;
        float d = sdRoundBox(p, size, size * 0.08);

        float w = mix(0.0016, 0.0042, k);
        float stroke = 1.0 - smoothstep(w - px, w + px, abs(d));

        // 影：右下にずらした柔らかい線
        vec2 ps = rot(ang) * (uv - vec2(0.006, -0.008));
        float ds = sdRoundBox(ps, size, size * 0.08);
        shadow = max(shadow, (1.0 - smoothstep(0.0, 0.014, abs(ds))) * 0.10);

        if (i == shuIdx) {
            float fill = 1.0 - smoothstep(-px, px, d);
            float inner = 1.0 - smoothstep(-px, px, d + w * 5.0);
            shuMask = max(shuMask, (fill - inner) * 0.9);
            stroke *= 0.0;
        }
        lineAcc = max(lineAcc, stroke * mix(0.75, 1.0, k));
    }

    col *= 1.0 - shadow;
    col = mix(col, SHU, shuMask);
    col = mix(col, INK, lineAcc);

    // 中心の小さな朱の点
    float dot0 = 1.0 - smoothstep(0.010 - px, 0.010 + px, length(uv));
    col = mix(col, SHU, dot0);

    fragColor = vec4(col, 1.0);
}
