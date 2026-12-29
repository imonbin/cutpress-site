// CUTPRESS shader 026 "Breathing Julia" — フラクタル：生成りの紙に墨で描いたジュリア集合が、ゆっくり呼吸するように形を変え、朱の縁取りが渦の奥へ流れ込む

// smooth-iteration Julia set with an orbit trap; c travels a slow closed loop

const vec3 PAPER = vec3(0.961, 0.953, 0.929);
const vec3 INK   = vec3(0.090, 0.094, 0.098);
const vec3 VERM  = vec3(0.706, 0.278, 0.165);

vec3 shade(vec2 p, vec2 c) {
    vec2 z = p;
    float trap = 1e3;
    float n = 0.0;
    const float MAXI = 96.0;
    for (int i = 0; i < 96; i++) {
        z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
        trap = min(trap, abs(length(z - vec2(0.15, 0.0)) - 0.45));
        if (dot(z, z) > 256.0) break;
        n += 1.0;
    }
    if (n >= MAXI) {
        // interior: deep ink with a faint vermilion glow from the trap
        float g = exp(-6.0 * trap);
        return mix(INK, VERM * 0.55, 0.35 * g);
    }
    float sn = n - log2(log2(dot(z, z))) + 4.0;
    float t = clamp(sn / 40.0, 0.0, 1.0);
    // soft ink wash that deepens toward the set
    vec3 col = mix(PAPER, INK, pow(t, 1.6));
    // vermilion halo with fine bands slowly flowing inward
    float band = 0.5 + 0.5 * cos(6.2832 * (sn * 0.18 - iTime * 0.12));
    float halo = smoothstep(0.12, 0.45, t) * (1.0 - smoothstep(0.75, 1.0, t));
    col = mix(col, VERM, halo * (0.35 + 0.4 * band));
    // fine ink line from the orbit trap
    col = mix(col, INK, 0.45 * exp(-50.0 * trap) * smoothstep(0.05, 0.3, t));
    return col;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    float T = iTime * 0.06;
    // closed loop for c around the main cardioid edge
    float a = 2.55 + 0.22 * sin(T);
    vec2 c = (0.7885 + 0.015 * cos(2.0 * T)) * vec2(cos(a), sin(a));

    float rot = 0.15 * sin(T * 0.7);
    mat2 R = mat2(cos(rot), -sin(rot), sin(rot), cos(rot));
    float zoom = 1.3 + 0.08 * sin(T * 1.3);

    vec3 acc = vec3(0.0);
    // 2 diagonal samples for cleaner edges (light enough for phones)
    for (int k = 0; k < 2; k++) {
        vec2 o = vec2(float(k)) * 0.5 - 0.25;
        vec2 uv = (2.0 * (fragCoord + o) - iResolution.xy) / iResolution.y;
        acc += shade(R * uv * zoom, c);
    }
    vec3 col = acc * 0.5;

    // paper grain and soft vignette
    vec2 q = fragCoord / iResolution.xy;
    float grain = fract(sin(dot(floor(fragCoord), vec2(12.9898, 78.233))) * 43758.5453);
    col *= 0.97 + 0.03 * grain;
    col *= mix(0.82, 1.0, smoothstep(1.1, 0.3, length(q - 0.5) * 1.4));
    fragColor = vec4(col, 1.0);
}
