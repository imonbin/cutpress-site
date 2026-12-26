// CUTPRESS shader 023 "Gyroid Drift" — ジャイロイド：球に切り取ったジャイロイドの網目が生成りの部屋でゆっくり回り、朱の光の帯が内側をくぐり抜ける

// ジャイロイド（三重周期極小曲面 sin x cos y + sin y cos z + sin z cos x = 0）を
// 薄い殻にして球で切り取り、レイマーチングで描く。色は生成り・墨・朱。

const float S = 5.2;    // ジャイロイドの細かさ
const float R = 1.05;   // 切り取る球の半径

float gyroid(vec3 p) {
    return dot(sin(p), cos(p.yzx));
}

mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }

mat3 objRot;

float sdObj(vec3 p) {
    vec3 q = objRot * p;
    // 網目がゆっくり呼吸するよう、位相を時間で少しずらす
    float g = gyroid(q * S + vec3(0.0, 0.0, iTime * 0.15)) / S;
    float shell = abs(g) - 0.028;
    float sph = length(q) - R;
    return max(shell * 0.6, sph);
}

float sdFloor(vec3 p) { return p.y + 1.25; }

float map(vec3 p) { return min(sdObj(p), sdFloor(p)); }

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.001, 0.0);
    return normalize(vec3(
        map(p + e.xyy) - map(p - e.xyy),
        map(p + e.yxy) - map(p - e.yxy),
        map(p + e.yyx) - map(p - e.yyx)));
}

float calcAO(vec3 p, vec3 n) {
    float occ = 0.0, sca = 1.0;
    for (int i = 0; i < 4; i++) {
        float h = 0.02 + 0.07 * float(i);
        occ += (h - map(p + n * h)) * sca;
        sca *= 0.75;
    }
    return clamp(1.0 - 3.0 * occ, 0.0, 1.0);
}

float softShadow(vec3 ro, vec3 rd) {
    float res = 1.0, t = 0.03;
    for (int i = 0; i < 28; i++) {
        float h = sdObj(ro + rd * t);
        res = min(res, 10.0 * h / t);
        t += clamp(h, 0.03, 0.25);
        if (res < 0.01 || t > 4.0) break;
    }
    return clamp(res, 0.0, 1.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float T = iTime;

    objRot = rotX(0.35 * sin(T * 0.11)) * rotY(T * 0.12);

    vec3 paper = vec3(0.961, 0.953, 0.929);   // #F5F3ED
    vec3 sumi  = vec3(0.090, 0.094, 0.098);   // #171819
    vec3 shu   = vec3(0.706, 0.278, 0.165);   // #B4472A

    // カメラはわずかに上から、左右へゆっくり揺れる
    float ca = 0.35 * sin(T * 0.07);
    vec3 ro = vec3(4.6 * sin(ca), 1.3, -4.6 * cos(ca));
    vec3 ta = vec3(0.0, -0.15, 0.0);
    vec3 fw = normalize(ta - ro);
    vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
    vec3 uu = cross(rt, fw);
    vec3 rd = normalize(uv.x * rt + uv.y * uu + 1.9 * fw);

    // 背景：生成りの壁、上が少し明るい
    vec3 bg = mix(paper * 0.88, paper, smoothstep(-0.4, 0.5, uv.y));
    vec3 col = bg;

    float d = 0.0;
    bool hit = false;
    for (int i = 0; i < 100; i++) {
        float h = map(ro + rd * d);
        if (h < 0.0008) { hit = true; break; }
        d += h;
        if (d > 14.0) break;
    }

    vec3 L = normalize(vec3(-0.6, 0.9, -0.45));

    if (hit) {
        vec3 p = ro + rd * d;
        vec3 n = calcNormal(p);
        float ao = calcAO(p, n);
        float sh = softShadow(p + n * 0.003, L);
        float dif = max(dot(n, L), 0.0);
        float hemi = 0.5 + 0.5 * n.y;

        if (sdObj(p) < sdFloor(p)) {
            vec3 q = objRot * p;
            // 表面は生成りの磁器、球の縁に近い切り口ほど墨が差す
            float cut = smoothstep(R - 0.06, R - 0.002, length(q));
            vec3 base = mix(paper * 0.96, mix(sumi, paper, 0.45), cut * 0.8);

            // 朱の光の帯：斜めの平面が網目の内側をゆっくり通り抜ける（約 21 秒で一巡）
            float w = dot(q, normalize(vec3(0.3, 1.0, 0.2)));
            float ph = mod(T * 0.3, 2.0 * 3.14159265);
            float band = exp(-pow((w - 1.4 * sin(ph - 1.2)) * 7.0, 2.0));
            base = mix(base, shu, 0.9 * band);

            float spec = pow(max(dot(reflect(rd, n), L), 0.0), 24.0);
            col = base * vec3(1.0, 0.985, 0.95) * (0.50 + 0.22 * hemi + 0.70 * dif * sh) * ao;
            col += 0.25 * spec * sh * paper;
            col += shu * band * 0.25 * (1.0 - cut);
            // 内側の奥まった所はほんのり墨色に沈む
            col = mix(col, sumi * 1.6, (1.0 - ao) * 0.22);
        } else {
            // 床：背景と溶け合う生成り、柔らかい影
            float fade = smoothstep(11.0, 4.0, d);
            vec3 fl = paper * (0.80 + 0.18 * sh) * mix(0.75, 1.0, ao);
            col = mix(bg, fl, fade);
        }
    }

    // ビネットとトーン
    col *= 1.0 - 0.22 * dot(uv, uv);
    col = pow(clamp(col, 0.0, 1.0), vec3(0.95));

    fragColor = vec4(col, 1.0);
}
