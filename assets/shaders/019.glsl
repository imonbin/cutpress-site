// CUTPRESS shader 019 "Turning Noon" — ミニマル・ライティング：生成りの部屋に置かれた朱の球と墨の台座へ、窓の光がゆっくり巡って柔らかな影を落とす
// 生成り #F5F3ED / 墨 #171819 / 朱 #B4472A

const vec3 KINARI = vec3(0.961, 0.953, 0.929);
const vec3 SUMI   = vec3(0.090, 0.094, 0.098);
const vec3 SHU    = vec3(0.706, 0.278, 0.165);

float sdBox(vec3 p, vec3 b) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float sdRoundBox(vec3 p, vec3 b, float r) { return sdBox(p, b - r) - r; }

// id: 0 = floor/wall, 1 = plinth, 2 = sphere
vec2 map(vec3 p) {
    float t = iTime;
    // floor and back wall joined by a soft cove
    float fl = p.y;
    float wl = 3.2 - p.z;
    float room = -log(exp(-fl * 6.0) + exp(-wl * 6.0)) / 6.0;
    vec2 res = vec2(room, 0.0);

    float plinth = sdRoundBox(p - vec3(-0.5, 0.6, 0.45), vec3(0.34, 0.6, 0.34), 0.03);
    if (plinth < res.x) res = vec2(plinth, 1.0);

    float bob = 0.0;
    float sph = length(p - vec3(0.75, 0.48 + bob, -0.05)) - 0.48;
    if (sph < res.x) res = vec2(sph, 2.0);
    return res;
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.0015, 0.0);
    return normalize(vec3(
        map(p + e.xyy).x - map(p - e.xyy).x,
        map(p + e.yxy).x - map(p - e.yxy).x,
        map(p + e.yyx).x - map(p - e.yyx).x));
}

float softShadow(vec3 ro, vec3 rd) {
    float res = 1.0;
    float t = 0.02;
    for (int i = 0; i < 32; i++) {
        float h = map(ro + rd * t).x;
        res = min(res, 9.0 * h / t);
        t += clamp(h, 0.02, 0.35);
        if (res < 0.002 || t > 8.0) break;
    }
    return clamp(res, 0.0, 1.0);
}

float ao(vec3 p, vec3 n) {
    float occ = 0.0, sca = 1.0;
    for (int i = 1; i <= 5; i++) {
        float h = 0.03 + 0.11 * float(i);
        occ += (h - map(p + n * h).x) * sca;
        sca *= 0.75;
    }
    return clamp(1.0 - 1.6 * occ, 0.0, 1.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    // camera: very slight sway
    float sway = 0.12 * sin(t * 0.3142);
    vec3 ro = vec3(sway, 1.35, -4.2);
    vec3 ta = vec3(0.1, 0.55, 0.6);
    vec3 ww = normalize(ta - ro);
    vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
    vec3 vv = cross(uu, ww);
    vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.7 * ww);

    // light circles overhead once every 20 s
    float a = t * 0.31416;
    vec3 ldir = normalize(vec3(cos(a) * 1.3, 1.25 + 0.25 * sin(a * 2.0), -1.0 + sin(a) * 0.45));

    float d = 0.0;
    vec2 h = vec2(0.0);
    for (int i = 0; i < 96; i++) {
        h = map(ro + rd * d);
        if (abs(h.x) < 0.0008 * d || d > 20.0) break;
        d += h.x;
    }

    vec3 col = pow(KINARI, vec3(2.2));
    if (d < 20.0) {
        vec3 p = ro + rd * d;
        vec3 n = calcNormal(p);
        vec3 alb;
        float spec = 0.0;
        if (h.y < 0.5) {
            alb = KINARI * 0.93;
            // faint paper grain on the room
            alb *= mix(0.9, 1.0, smoothstep(0.0, 1.2, p.y + 0.5 * (3.2 - p.z)));
        } else if (h.y < 1.5) {
            alb = SUMI;
            spec = 0.25;
        } else {
            alb = SHU;
            spec = 0.55;
        }

        alb = pow(alb, vec3(2.2));
        float dif = clamp(dot(n, ldir), 0.0, 1.0);
        float sh = dif > 0.0 ? softShadow(p + n * 0.004, ldir) : 0.0;
        float occ = ao(p, n);
        float sky = 0.5 + 0.5 * n.y;
        float bounce = clamp(-n.y, 0.0, 1.0) + 0.3 * clamp(dot(n, -ldir), 0.0, 1.0);

        vec3 sun = vec3(1.0, 0.95, 0.86);
        vec3 lin = vec3(0.0);
        lin += 1.5 * dif * sh * sun;
        lin += 0.38 * sky * vec3(0.93, 0.94, 0.97) * occ;
        lin += 0.18 * bounce * vec3(1.0, 0.86, 0.74) * occ;
        col = alb * lin;

        vec3 hv = normalize(ldir - rd);
        float sp = pow(clamp(dot(n, hv), 0.0, 1.0), 48.0) * dif * sh;
        float fre = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 4.0);
        col += spec * sp * sun;
        col += spec * 0.12 * fre * KINARI * occ;

        // fade into the paper colour with distance
        col = mix(col, pow(KINARI * 0.9, vec3(2.2)), 1.0 - exp(-0.003 * d * d));
    }

    // gentle tone mapping toward the site's warm palette
    col = col / (1.0 + 0.15 * col);
    col = pow(clamp(col, 0.0, 1.0), vec3(0.4545));
    col = mix(col, col * vec3(1.01, 1.0, 0.97), 0.5);

    // soft vignette
    vec2 q = fragCoord / iResolution.xy;
    col *= 0.82 + 0.18 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.2);

    fragColor = vec4(col, 1.0);
}
