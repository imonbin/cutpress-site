// CUTPRESS shader 007 "Seigaiha Tide" — 和柄：青海波の波紋がゆっくり寄せては返す
// 青海波（せいがいは）。重なる扇形の同心円を、手前（下）の段が上の段を覆う順で描く。
// 輪の模様は内側から外へゆっくり流れ、朱の光の帯が斜めに通り過ぎる。約20秒でループ。

const float TAU = 6.2831853;

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = (fragCoord - 0.5*iResolution.xy) / iResolution.y;
    float T = mod(iTime, 20.0) / 20.0;           // 0..1 のループ時間

    // 少し傾けて、ゆっくり横へ流す（1ループでちょうど1タイル分）
    float sc = 4.2;
    vec2 p = uv * sc;
    p.x += T * 1.0;
    p.y += 0.06 * sin(TAU * T);

    // 円の配置：横間隔1、段の間隔0.5、奇数段は0.5ずらす。半径は1（扇が段を覆う）
    const float R = 0.98;
    const float H = 0.5;
    float row0 = floor(p.y / H);

    float bestY = 1e9;
    vec2 bestC = vec2(0.0);
    float bestD = 0.0;
    // 下の段ほど手前。中心の y が小さい円を優先
    for(int j = -2; j <= 0; j++){
        float r = row0 + float(j);
        float off = mod(r, 2.0) * 0.5;
        float cy = r * H;
        float cx0 = floor(p.x - off + 0.5) + off;
        for(int i = -1; i <= 1; i++){
            vec2 c = vec2(cx0 + float(i), cy);
            float d = length(p - c);
            if(d < R && p.y >= cy && cy < bestY){
                bestY = cy; bestC = c; bestD = d;
            }
        }
    }

    // 扇の中の同心円の輪
    float rings = 5.0;
    float x = bestD / R;                          // 0..1
    float flow = x * rings - T * 1.0 * 1.0;       // 外へ流れる（1ループで1輪分）
    float f = fract(flow);
    float aa = fwidth(flow) * 1.2;
    float band = smoothstep(0.5 - 0.17 - aa, 0.5 - 0.17 + aa, f) * (1.0 - smoothstep(0.5 + 0.17 - aa, 0.5 + 0.17 + aa, f));

    // 扇ごとのわずかな色の揺らぎ
    float h = fract(sin(dot(bestC, vec2(12.9898, 78.233))) * 43758.5453);

    // 色：藍の地、生成りの線、朱の光
    vec3 ai    = vec3(0.10, 0.17, 0.27);
    vec3 aiDeep= vec3(0.06, 0.09, 0.15);
    vec3 kinari= vec3(0.961, 0.953, 0.929);
    vec3 shu   = vec3(0.706, 0.278, 0.165);

    vec3 base = mix(aiDeep, ai, 0.55 + 0.45*x + 0.15*(h - 0.5));
    vec3 ink  = mix(kinari * 0.88, kinari, x);

    // 斜めに通る朱の光（ループする）
    float diag = dot(uv, normalize(vec2(1.0, 0.6)));
    float wave = sin(TAU * (diag * 0.55 - T));
    float glow = smoothstep(0.55, 1.0, wave);
    ink = mix(ink, mix(shu, kinari, 0.15), glow * 0.85 * smoothstep(0.2, 0.9, x));

    vec3 col = mix(base, ink, band);

    // 扇の外周の縁取り（重なりの境目をくっきり）
    float edge = smoothstep(R - 0.02, R - 0.045, bestD);
    col *= mix(0.55, 1.0, edge);

    // 周辺減光と細かな紙の質感
    float vig = 1.0 - 0.35 * dot(uv, uv);
    float grain = fract(sin(dot(fragCoord, vec2(12.9898, 78.233))) * 43758.5453);
    col = col * vig + (grain - 0.5) * 0.02;

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
