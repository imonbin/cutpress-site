// CUTPRESS shader 029 "First Sunrise" — 日の出：生成りに明けていく空に朱の初日がのぼり、凪いだ海に光の道がきらめいて、薄雲がゆっくり流れる

// 初日の出。太陽は20秒周期でわずかに上下し（呼吸のようなループ）、
// 海面のきらめきと雲は周期的なノイズでゆっくり流れる。

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = p * 2.03 + vec2(1.7, 9.2);
        a *= 0.5;
    }
    return v;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    vec3 kinari = vec3(0.961, 0.953, 0.929);
    vec3 sumi   = vec3(0.090, 0.094, 0.098);
    vec3 shu    = vec3(0.706, 0.278, 0.165);

    float horizon = -0.08;
    float breathe = 0.5 - 0.5 * cos(t * 6.2831853 / 20.0);
    vec2 sunPos = vec2(0.0, horizon + 0.05 + 0.07 * breathe);
    float sunR = 0.085;

    vec3 col;

    if (uv.y > horizon) {
        // 空：上は淡い藍墨、地平線に向かって生成り〜朱
        float h = clamp((uv.y - horizon) / 0.6, 0.0, 1.0);
        vec3 top = mix(vec3(0.36, 0.40, 0.47), sumi, 0.25);
        vec3 mid = mix(kinari, vec3(0.93, 0.80, 0.68), 0.55);
        vec3 low = mix(shu, vec3(0.93, 0.62, 0.45), 0.55);
        col = mix(low, mid, smoothstep(0.0, 0.35, h));
        col = mix(col, top, smoothstep(0.35, 1.0, h));

        // 太陽の光暈
        float d = length(uv - sunPos);
        col += vec3(0.95, 0.55, 0.32) * 0.35 * exp(-d * 6.0);
        col = mix(col, kinari, 0.25 * exp(-d * 14.0));

        // 太陽本体（下端が少し明るいグラデ）
        float disc = smoothstep(sunR, sunR - 0.004, d);
        vec3 sunCol = mix(vec3(0.86, 0.36, 0.20), vec3(0.98, 0.74, 0.52), smoothstep(sunR, -sunR, uv.y - sunPos.y));
        col = mix(col, sunCol, disc);

        // 薄雲の帯（横に流れる）
        vec2 cp = vec2(uv.x * 1.6 + t * 0.018, (uv.y - horizon) * 7.0);
        float band = smoothstep(0.02, 0.10, uv.y - horizon) * smoothstep(0.42, 0.15, uv.y - horizon);
        float c = fbm(cp + vec2(0.0, fbm(cp * 0.7 - t * 0.01)));
        float cloud = smoothstep(0.46, 0.74, c) * band;
        float lit = exp(-length(uv - sunPos) * 3.0);
        vec3 cloudCol = mix(vec3(0.48, 0.42, 0.42), vec3(0.98, 0.70, 0.52), lit);
        col = mix(col, cloudCol, cloud * 0.75);

        // 遠くに鳥が二羽、ゆっくり横切る（40秒ループ）
        for (int i = 0; i < 2; i++) {
            float fi = float(i);
            float px = mod(t * 0.03 + fi * 0.07, 1.6) - 0.8;
            vec2 bp = uv - vec2(px * 1.2, 0.22 + fi * 0.035);
            float flap = 0.35 * sin(t * 3.0 + fi * 1.7);
            bp.x = abs(bp.x);
            float wing = abs(bp.y - bp.x * (0.5 + flap) + bp.x * bp.x * 12.0);
            float bird = smoothstep(0.0028, 0.0, wing) * step(bp.x, 0.018);
            col = mix(col, sumi, bird * 0.8);
        }
    } else {
        // 海
        float depth = horizon - uv.y;
        float persp = 1.0 / (depth + 0.03);
        vec2 wp = vec2(uv.x * persp * 0.9, persp * 1.2);
        float w = fbm(wp * vec2(1.0, 0.35) + vec2(t * 0.05, -t * 0.12));
        float w2 = fbm(wp * vec2(2.2, 0.6) + vec2(-t * 0.07, -t * 0.2));
        float wave = w * 0.6 + w2 * 0.4;

        vec3 seaNear = mix(sumi, vec3(0.20, 0.23, 0.28), 0.5);
        vec3 seaFar = vec3(0.62, 0.50, 0.48);
        col = mix(seaFar, seaNear, smoothstep(0.0, 0.35, depth));
        col += (wave - 0.5) * 0.08;

        // 光の道：太陽の真下、水平線から手前に広がる
        float width = 0.03 + depth * 0.55;
        float path = exp(-pow(uv.x - sunPos.x, 2.0) / (width * width));
        float sparkle = smoothstep(0.55, 0.85, w2 + 0.25 * noise(wp * 6.0 + t * 0.3));
        vec3 glint = mix(vec3(0.90, 0.45, 0.26), vec3(1.0, 0.86, 0.68), sparkle);
        col += glint * path * (0.25 + 0.9 * sparkle) * (0.55 + 0.45 * breathe) * smoothstep(0.55, 0.0, depth);

        // 水平線のにじみ
        col = mix(col, vec3(0.93, 0.66, 0.50), 0.5 * exp(-depth * 60.0));
    }

    // 紙の質感とビネット
    col *= 0.9 + 0.1 * smoothstep(1.1, 0.2, length(uv));
    col += (hash(fragCoord) - 0.5) * 0.015;

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
