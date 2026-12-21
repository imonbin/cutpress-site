// CUTPRESS shader 018 "Mercury Drop" — 液体メタル：生成りの部屋に浮かぶ水銀の雫が、ゆっくり溶け合っては離れ、朱の灯りを映す
// 生成り #F5F3ED / 墨 #171819 / 朱 #B4472A

const vec3 KINARI = vec3(0.961, 0.953, 0.929);
const vec3 SUMI   = vec3(0.090, 0.094, 0.098);
const vec3 SHU    = vec3(0.706, 0.278, 0.165);
const float TAU = 6.28318530718;

float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
}

// 20秒で一周するループ
float loopT() { return fract(iTime / 20.0) * TAU; }

float map(vec3 p) {
    float t = loopT();
    float d = length(p) - 0.42;
    for (int i = 0; i < 4; i++) {
        float fi = float(i);
        float a = t * (fi < 2.0 ? 1.0 : -1.0) + fi * 1.5708;
        float r = 0.78 + 0.28 * sin(t * 2.0 + fi * 2.1);
        vec3 c = vec3(cos(a) * r, 0.38 * sin(t + fi * 1.7), sin(a) * r * 0.6);
        float s = length(p - c) - (0.22 + 0.05 * sin(t * 3.0 + fi));
        d = smin(d, s, 0.36);
    }
    // ゆるいうねり
    d += 0.006 * sin(p.x * 6.0 + t) * sin(p.y * 5.0 - t) * sin(p.z * 4.0 + t * 2.0);
    return d;
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.0015, 0.0);
    return normalize(vec3(
        map(p + e.xyy) - map(p - e.xyy),
        map(p + e.yxy) - map(p - e.yxy),
        map(p + e.yyx) - map(p - e.yyx)));
}

// 手続き的な環境：上は生成りの天窓、地平に朱の帯、下は墨の床
vec3 env(vec3 r) {
    float y = r.y;
    vec3 c = mix(mix(SUMI, KINARI * 0.5, 0.35), KINARI * 0.62, smoothstep(-0.45, 0.2, y));
    c = mix(c, KINARI * 1.05, smoothstep(0.35, 0.9, y));
    // 朱の灯り（地平の帯）
    float band = exp(-pow((y - 0.05) * 9.0, 2.0));
    float side = 0.6 + 0.4 * sin(atan(r.z, r.x) * 2.0 + loopT());
    c += SHU * band * 1.3 * side;
    // 天窓の四角い光
    vec2 q = r.xz / max(r.y, 0.05);
    float win = step(0.0, r.y) * smoothstep(0.62, 0.55, max(abs(q.x - 0.25), abs(q.y + 0.1)));
    c = mix(c, vec3(1.08, 1.06, 1.02), win * 0.8);
    return c;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = loopT();

    float ca = 0.35 * sin(t);
    vec3 ro = vec3(3.6 * sin(ca), 0.5, 3.6 * cos(ca));
    vec3 ta = vec3(0.0);
    vec3 ww = normalize(ta - ro);
    vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
    vec3 vv = cross(uu, ww);
    vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.7 * ww);

    // 背景：生成りの紙、下にかけて少し影
    vec3 bg = mix(KINARI * 0.86, KINARI, smoothstep(-0.5, 0.5, uv.y));
    bg *= 1.0 - 0.18 * dot(uv, uv);

    float d = 0.0;
    bool hit = false;
    for (int i = 0; i < 90; i++) {
        vec3 p = ro + rd * d;
        float h = map(p);
        if (h < 0.001) { hit = true; break; }
        d += h * 0.8;
        if (d > 7.0) break;
    }

    vec3 col = bg;

    // 床に落ちる柔らかい影（墨）
    float sh = exp(-pow(length((uv - vec2(0.0, -0.36)) * vec2(1.0, 4.5)) * 1.6, 2.0));
    col = mix(col, SUMI, sh * 0.22);

    if (hit) {
        vec3 p = ro + rd * d;
        vec3 n = calcNormal(p);
        vec3 r = reflect(rd, n);
        float fres = pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
        vec3 refl = env(r);
        // 金属：反射に少し冷たい墨を掛ける
        vec3 m = refl * mix(vec3(0.78, 0.80, 0.83), vec3(1.0), fres);
        // ハイライト
        vec3 L = normalize(vec3(0.4, 0.9, 0.3));
        float spec = pow(max(dot(r, L), 0.0), 60.0);
        m += vec3(1.0, 0.98, 0.95) * spec * 0.6;
        // くぼみに軽いAO
        float ao = clamp(map(p + n * 0.12) / 0.12, 0.0, 1.0);
        m *= 0.65 + 0.35 * ao;
        col = m;
    }

    // 縁の減光とトーン
    col = pow(clamp(col, 0.0, 1.2), vec3(0.95));
    col = col / (1.0 + 0.08 * col);
    fragColor = vec4(col, 1.0);
}
