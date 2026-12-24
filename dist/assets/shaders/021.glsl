// CUTPRESS shader 021 "Sea of Clouds at Dusk" — 雲海：夕暮れの雲海の上をゆっくり漂い、朱に沈む陽が雲の縁を淡く照らす
// 3D value noise の fbm を密度にして、少ないステップでボリュームをレイマーチする。

float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i + vec3(0, 0, 0)), hash(i + vec3(1, 0, 0)), f.x),
                   mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
                   mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

float fbm(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) {
        s += a * noise(p);
        p = p * 2.03 + vec3(0.7, 0.0, 1.3);
        a *= 0.5;
    }
    return s;
}

// 雲の密度：高さ 0 付近の層
float density(vec3 p, float t) {
    vec3 q = p * 0.35 + vec3(t * 0.04, 0.0, t * 0.02);
    float n = fbm(q);
    float layer = 1.0 - abs(p.y + 0.2) / 1.1;      // 層の厚み
    return clamp((n - 0.45) * 4.0 + layer - 0.6, 0.0, 1.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    // カメラ：雲の上をゆっくり前進し、わずかに揺れる
    vec3 ro = vec3(sin(t * 0.05) * 1.5, 1.35 + 0.15 * sin(t * 0.11), t * 0.35);
    vec3 ta = ro + vec3(sin(t * 0.07) * 0.3, -0.16, 1.0);
    vec3 ww = normalize(ta - ro);
    vec3 uu = normalize(cross(ww, vec3(0, 1, 0)));
    vec3 vv = cross(uu, ww);
    vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.6 * ww);

    vec3 sunDir = normalize(vec3(0.15, 0.12, 1.0));
    float sun = max(dot(rd, sunDir), 0.0);

    // 空：上は淡い墨がかった藍、地平は朱から生成りへ
    vec3 zenith = vec3(0.20, 0.22, 0.30);
    vec3 horizon = vec3(0.93, 0.62, 0.45);
    vec3 sky = mix(horizon, zenith, pow(clamp(rd.y + 0.05, 0.0, 1.0), 0.55));
    sky += vec3(1.0, 0.55, 0.32) * pow(sun, 16.0) * 0.45;
    sky = mix(sky, vec3(0.42, 0.30, 0.32), smoothstep(0.0, -0.25, rd.y)); // 雲の下は薄暮の影
    sky += vec3(1.0, 0.85, 0.7) * pow(sun, 900.0) * 1.2;

    // 雲のボリュームレイマーチ（雲層 y∈[-1.3, 0.9] の区間だけ）
    vec4 acc = vec4(0.0);
    if (rd.y < 0.0) {
        float tEnter = (ro.y - 0.9) / -rd.y;
        float tExit  = min((ro.y + 1.3) / -rd.y, 30.0);
        float stepLen = (tExit - tEnter) / 56.0;
        float d = tEnter + stepLen * hash(vec3(fragCoord, 1.0));
        for (int i = 0; i < 56; i++) {
            if (acc.a > 0.97 || d > tExit) break;
            vec3 p = ro + rd * d;
            float den = density(p, t);
            if (den > 0.01) {
                // 陽の方向へ1点だけ覗いて陰影
                float dl = density(p + sunDir * 0.35, t);
                float lit = clamp((den - dl) * 2.5 + 0.25, 0.0, 1.0);
                vec3 shade = mix(vec3(0.24, 0.22, 0.28), vec3(0.97, 0.94, 0.88), lit);
                shade += vec3(0.71, 0.28, 0.16) * pow(sun, 6.0) * lit * 0.9;   // 朱の縁取り
                shade = mix(shade, horizon, pow(clamp(d / 30.0, 0.0, 1.0), 1.5) * 0.7); // 遠景を空へ溶かす
                float a = den * stepLen * 2.2;
                a = clamp(a, 0.0, 1.0);
                acc.rgb += shade * a * (1.0 - acc.a);
                acc.a += a * (1.0 - acc.a);
            }
            d += stepLen;
        }
    }

    vec3 col = mix(sky, acc.rgb / max(acc.a, 1e-3), acc.a);
    // 陽のにじみ
    col += vec3(0.9, 0.45, 0.25) * pow(sun, 4.0) * 0.12;

    // 仕上げ：軽いトーン調整とヴィネット
    col = pow(col, vec3(0.95));
    vec2 q = fragCoord / iResolution.xy;
    col *= 0.85 + 0.15 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.2);
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
