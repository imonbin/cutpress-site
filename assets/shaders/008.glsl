// CUTPRESS shader 008 "Shallow Light" — 水面・コースティクス：浅瀬の底でゆらめく光の網
// 浅い水の底に落ちるコースティクス（集光模様）。反復する波の歪みで光の網を作り、
// 生成りの砂地に薄い青緑の水を重ね、朱の小石を一つ沈める。約24秒でループ。

#define TAU 6.28318530718

// 周期的に繰り返す歪み反復で光の網を作る（古典的な水面コースティクスの手法）
float caustic(vec2 p, float t) {
    vec2 i = p;
    float c = 1.0;
    float inten = 0.005;
    for (int n = 0; n < 5; n++) {
        // 整数倍の速さにしてループさせる（-2, -1, 3, 1, 2）
        float k = float(n) - 2.0;
        if (n == 2) k = 3.0;
        float tt = t * k;
        i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
        c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
    }
    c /= 5.0;
    c = 1.17 - pow(c, 1.4);
    return pow(abs(c), 8.0);
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;

    // 24秒ループの位相
    float ph = fract(iTime / 24.0) * TAU;
    float t = ph;  // caustic 内の三角関数は TAU 周期なのでループする

    // 水面の屈折で底がわずかに揺れる
    vec2 wob = 0.012 * vec2(sin(p.y * 7.0 + ph * 2.0), cos(p.x * 6.0 - ph * 3.0));
    vec2 q = p + wob;

    // 光の網（色収差で少しにじませる）
    vec2 cp = q * TAU * 0.9 - vec2(250.0);
    float cr = caustic(cp + vec2(0.035, 0.0), t);
    float cg = caustic(cp, t);
    float cb = caustic(cp - vec2(0.035, 0.0), t);
    vec3 light = clamp(vec3(cr, cg, cb), 0.0, 1.0);

    // 砂地：生成り基調、細かなムラ
    float sand = vnoise(q * 18.0) * 0.5 + vnoise(q * 55.0) * 0.5;
    vec3 base = vec3(0.961, 0.953, 0.929);              // #F5F3ED
    vec3 bed = mix(base * 0.80, base * 0.92, sand);

    // 浅い水の色（青緑）を奥ほど濃く
    float depth = smoothstep(-0.6, 0.7, p.y + 0.15 * sin(p.x * 1.5 + ph));
    vec3 water = mix(vec3(0.55, 0.76, 0.74), vec3(0.20, 0.40, 0.45), depth);
    vec3 col = mix(bed, bed * water * 1.15, 0.78);

    // 朱の小石（影とともに）
    vec2 sp = q - vec2(0.28, -0.12);
    float stoneD = length(sp * vec2(1.0, 1.35)) - 0.075;
    float shadow = smoothstep(0.05, -0.02, length((sp - vec2(-0.03, -0.035)) * vec2(1.0, 1.35)) - 0.08);
    col *= 1.0 - 0.28 * shadow;
    vec3 shu = vec3(0.706, 0.278, 0.165);               // #B4472A
    vec3 stone = shu * (0.85 + 0.25 * vnoise(sp * 40.0)) * water * 1.4;
    stone += 0.25 * smoothstep(0.06, 0.0, length(sp - vec2(-0.025, 0.03)));
    col = mix(col, stone, smoothstep(0.004, -0.004, stoneD));

    // 光の網を加算（水色に寄せた明るい光）
    vec3 lightTint = vec3(1.0, 0.98, 0.90);
    col += light * lightTint * mix(0.70, 0.40, depth);

    // 墨のビネット
    float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.3, 1.0)));
    col = mix(vec3(0.090, 0.094, 0.098), col, 0.25 + 0.75 * vig);

    col = pow(clamp(col, 0.0, 1.0), vec3(0.95));
    fragColor = vec4(col, 1.0);
}
