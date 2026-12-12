// CUTPRESS shader 010 "Paper Tower" — レイマーチング：ねじれの波がゆっくり昇り降りする紙の塔
// Stacked rounded-box SDF slabs with per-layer rotation, soft shadow, seamless 24s loop.

#define PI 3.14159265

const vec3 PAPER = vec3(0.961, 0.953, 0.929);
const vec3 INK   = vec3(0.090, 0.094, 0.098);
const vec3 SHU   = vec3(0.706, 0.278, 0.165);

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float sdRoundBox(vec3 p, vec3 b, float r) {
    vec3 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// 14 thin slabs stacked; each one turns a little behind the one below,
// so a slow wave of twist travels up and back down the tower.
const float N = 14.0;
const float GAP = 0.1;

float slabAngle(float k) {
    float T = iTime * (2.0 * PI / 24.0);
    return 0.9 * sin(T - k * 0.32) + k * 0.06;
}

vec2 scene(vec3 p) {
    float floorD = p.y + 0.85;
    float y = p.y + 0.8;
    float k0 = clamp(floor(y / GAP), 0.0, N - 1.0);
    float d = 1e5;
    float m = 0.0;
    for (int j = -1; j <= 1; j++) {
        float k = clamp(k0 + float(j), 0.0, N - 1.0);
        vec3 q = p;
        q.y = y - (k + 0.5) * GAP;
        q.xz = rot(slabAngle(k)) * q.xz;
        float w = 0.62 - 0.018 * k;
        float s = sdRoundBox(q, vec3(w, 0.028, w * 0.64), 0.02);
        if (s < d) { d = s; float r5 = mod(k, 5.0); m = (r5 == 2.0) ? 1.0 : ((k == N - 1.0 || r5 == 4.0 && k < 6.0) ? 2.0 : 0.0); }
    }
    if (floorD < d) return vec2(floorD, -1.0);
    return vec2(d, m);
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.0015, 0.0);
    return normalize(vec3(
        scene(p + e.xyy).x - scene(p - e.xyy).x,
        scene(p + e.yxy).x - scene(p - e.yxy).x,
        scene(p + e.yyx).x - scene(p - e.yyx).x));
}

float softShadow(vec3 ro, vec3 rd) {
    float res = 1.0;
    float t = 0.03;
    for (int i = 0; i < 32; i++) {
        float h = scene(ro + rd * t).x;
        res = min(res, 10.0 * h / t);
        t += clamp(h, 0.02, 0.25);
        if (res < 0.01 || t > 5.0) break;
    }
    return clamp(res, 0.0, 1.0);
}

float ao(vec3 p, vec3 n) {
    float o = 0.0, s = 1.0;
    for (int i = 1; i <= 4; i++) {
        float h = 0.06 * float(i);
        o += (h - scene(p + n * h).x) * s;
        s *= 0.7;
    }
    return clamp(1.0 - 2.2 * o, 0.0, 1.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;

    float yaw = 0.35 + (iMouse.z > 0.0 ? (iMouse.x / iResolution.x - 0.5) * 3.0 : 0.0);
    vec3 ro = vec3(4.2 * sin(yaw), 1.9, 4.2 * cos(yaw));
    vec3 ta = vec3(0.0, -0.2, 0.0);
    vec3 fw = normalize(ta - ro);
    vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(rt, fw);
    vec3 rd = normalize(fw * 1.9 + rt * uv.x + up * uv.y);

    float t = 0.0;
    vec2 h = vec2(0.0);
    bool hit = false;
    for (int i = 0; i < 100; i++) {
        h = scene(ro + rd * t);
        if (h.x < 0.001) { hit = true; break; }
        t += h.x * 0.8;
        if (t > 12.0) break;
    }

    vec3 bg = PAPER * (1.0 - 0.10 * length(uv));
    vec3 col = bg;

    if (hit) {
        vec3 p = ro + rd * t;
        vec3 n = calcNormal(p);
        vec3 L = normalize(vec3(-0.5, 0.9, 0.35));
        float dif = max(dot(n, L), 0.0) * softShadow(p + n * 0.002, L);
        float occ = ao(p, n);
        float sky = 0.5 + 0.5 * n.y;

        if (h.y < 0.0) {
            // floor: paper, catching shadow and a faint vermilion bounce
            col = PAPER * 0.93 * (0.68 + 0.32 * dif) * (0.6 + 0.4 * occ);
            col = mix(col, bg, smoothstep(3.0, 9.0, t));
        } else {
            vec3 base = h.y > 1.5 ? INK : (h.y > 0.5 ? SHU : PAPER * 0.96);
            vec3 V = -rd;
            vec3 H = normalize(L + V);
            float spec = pow(max(dot(n, H), 0.0), 30.0) * dif * (h.y > 1.5 ? 0.6 : 0.15);
            float fre = pow(1.0 - max(dot(n, V), 0.0), 4.0);
            col = base * (0.38 * sky + 0.72 * dif) * (0.35 + 0.65 * occ);
            col += PAPER * 0.12 * fre * occ;      // soft paper rim
            col += vec3(1.0, 0.98, 0.94) * spec * 0.9;
        }
    }

    col = pow(col, vec3(0.97));
    col *= 1.0 - 0.18 * dot(uv, uv);
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
