// CUTPRESS shader 028 "Year-End Fireworks" — 花火：墨色の夜空に朱と生成りの菊花火がゆっくり咲いては散り、静かな水面にその光が揺れて映る

// 3つの花火が6秒周期で順に打ち上がる。打ち上げ→開花→垂れて消える、をループ。
const float PERIOD = 6.0;
const float RISE   = 0.9;
const int   NSPARK = 44;
const float HORIZON = -0.30;

float hash11(float n){ return fract(sin(n * 127.1) * 43758.5453); }
vec2  hash21(float n){ return fract(sin(vec2(n * 127.1, n * 311.7)) * 43758.5453); }

vec3 shellColor(float id){
    float h = hash11(id * 3.7 + 1.3);
    if (h < 0.4) return vec3(1.00, 0.42, 0.22);   // 朱
    if (h < 0.75) return vec3(1.00, 0.82, 0.52);  // 金・生成り
    return vec3(0.93, 0.91, 0.86);                // 白銀
}

// 1発ぶんの光（p は画面座標、t は全体時間）
vec3 shell(vec2 p, float t, float slot){
    float lt = mod(t + slot * 2.0 + 0.5, PERIOD);
    float cycle = floor((t + slot * 2.0 + 0.5) / PERIOD);
    float id = slot * 17.0 + cycle * 3.0;
    vec2 r = hash21(id + 0.5);
    vec2 c = vec2((r.x - 0.5) * 1.0, 0.02 + r.y * 0.16);
    vec3 col = shellColor(id);
    vec3 acc = vec3(0.0);

    if (lt < RISE) {
        // 打ち上げ：細い尾を引いて昇る
        float k = lt / RISE;
        float e = 1.0 - (1.0 - k) * (1.0 - k);
        vec2 head = vec2(c.x + sin(k * 9.0 + id) * 0.004, mix(HORIZON, c.y, e));
        vec2 d = p - head;
        acc += vec3(1.0, 0.85, 0.6) * 2.0e-5 / (dot(d, d) + 1.5e-5);
        float tail = smoothstep(0.004, 0.0, abs(p.x - head.x)) * smoothstep(head.y - 0.12, head.y, p.y) * step(p.y, head.y);
        acc += vec3(1.0, 0.6, 0.35) * tail * 0.35;
        return acc;
    }

    float a = lt - RISE;
    float R = 0.22 + r.x * 0.06;
    if (length(p - c) > R + 0.12 + 0.03 * a * a) return acc;   // 遠いピクセルは省く

    float fade = exp(-a * 0.75) * smoothstep(4.9, 3.6, a);
    float flash = exp(-a * 9.0);
    // 開花時のふわっとした光と煙
    float dc = length(p - c);
    acc += col * exp(-dc * dc / (0.02 + 0.03 * a)) * (0.10 * fade + 0.6 * flash);

    vec3 hot = mix(col, vec3(1.0, 0.97, 0.9), exp(-a * 2.5));
    vec3 col2 = shellColor(id + 5.0);
    vec3 hot2 = mix(col2, vec3(1.0, 0.95, 0.85), exp(-a * 3.0));
    for (int i = 0; i < NSPARK; i++) {
        float fi = float(i);
        float ang = 6.2831853 * (fi + hash11(id + fi) * 0.6) / float(NSPARK);
        vec2 dir = vec2(cos(ang), sin(ang));
        float tw = 0.8 + 0.2 * sin(a * 4.0 + fi * 2.3);
        // 外側の菊（長い尾）と内側の芯（短い尾）の2層
        for (int L = 0; L < 2; L++) {
            float fl = float(L);
            float sp = R * (fl < 0.5 ? 0.88 + 0.12 * hash11(id * 1.7 + fi) : 0.5);
            float a0 = a, a1 = max(a - (fl < 0.5 ? 0.75 : 0.35), 0.0);
            vec2 h0 = c + dir * sp * (1.0 - exp(-2.4 * a0)) - vec2(0.0, 0.03 * a0 * a0);
            vec2 h1 = c + dir * sp * (1.0 - exp(-2.4 * a1)) - vec2(0.0, 0.03 * a1 * a1);
            vec2 ba = h0 - h1, pa = p - h1;
            float hh = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
            vec2 d = pa - ba * hh;
            float w = 0.12 + 0.88 * hh * hh * hh;
            vec3 hc = fl < 0.5 ? hot : hot2;
            float ff = fl < 0.5 ? fade : fade * exp(-a * 0.6);
            acc += hc * w * tw * ff * 3.2e-5 / (dot(d, d) + 1.3e-5);
        }
    }
    return acc;
}

vec3 sky(vec2 p, float t){
    float g = clamp((p.y - HORIZON) / 0.8, 0.0, 1.0);
    vec3 top = vec3(0.045, 0.052, 0.085);
    vec3 low = vec3(0.13, 0.085, 0.09);
    vec3 col = mix(low, top, pow(g, 0.6));
    // かすかな星
    vec2 sg = floor(p * 90.0);
    float s = hash11(sg.x * 13.0 + sg.y * 157.0);
    vec2 sf = fract(p * 90.0) - 0.5;
    col += vec3(0.9, 0.88, 0.8) * step(0.985, s) * smoothstep(0.25, 0.0, length(sf)) * g * 0.35;
    return col;
}

vec3 scene(vec2 p, float t){
    vec3 col = sky(p, t);
    vec3 light = vec3(0.0);
    for (int k = 0; k < 3; k++) light += shell(p, t, float(k));
    col += light;
    return col;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;
    vec3 col;
    if (p.y >= HORIZON) {
        col = scene(p, t);
        // 地平の霞
        col += vec3(0.28, 0.14, 0.10) * exp(-(p.y - HORIZON) * 14.0) * 0.35;
    } else {
        // 水面：反転してさざ波で揺らし、暗く沈める
        float depth = HORIZON - p.y;
        float wave = sin(p.y * 120.0 / (depth + 0.05) * 0.08 + t * 1.2) * 0.010
                   + sin(p.x * 30.0 + p.y * 90.0 - t * 0.9) * 0.004;
        vec2 q = vec2(p.x + wave * (0.4 + depth * 3.0), 2.0 * HORIZON - p.y + wave * 0.3);
        vec3 ref = scene(q, t);
        col = ref * (0.6 - depth * 0.6) + vec3(0.03, 0.032, 0.045);
        col += vec3(0.28, 0.14, 0.10) * exp(-depth * 20.0) * 0.18;
    }
    // トーンと周辺減光
    col = 1.0 - exp(-col * 1.25);
    vec2 v = fragCoord / iResolution.xy - 0.5;
    col *= 1.0 - dot(v, v) * 0.6;
    col = pow(col, vec3(0.95));
    fragColor = vec4(col, 1.0);
}
