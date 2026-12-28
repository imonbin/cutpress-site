// CUTPRESS shader 025 "Slow Loom" — 織物：生成りと墨の糸が綾に織られた布がゆるやかに波打ち、朱の緯糸の帯が静かに織り進む

// twill weave with soft cylindrical thread shading, draped by slow folds

const float PI = 3.14159265;

float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }

// gentle drape height (periodic in time: loop of 2*PI/0.25 seconds)
float drape(vec2 p, float t) {
    return 0.55 * sin(p.x * 0.11 + t) * sin(p.y * 0.08 - t * 0.7 + 1.3)
         + 0.30 * sin((p.x + p.y) * 0.07 + t * 2.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime * 0.25;

    // threads per unit height
    float density = 46.0;
    vec2 p = uv * density;
    p = mat2(0.9659, -0.2588, 0.2588, 0.9659) * p; // slight bias, like cloth laid on a table

    // fabric fold: displace and shade by drape normal
    float h = drape(p, t);
    vec2 e = vec2(0.6, 0.0);
    vec2 g = vec2(drape(p + e.xy, t) - drape(p - e.xy, t),
                  drape(p + e.yx, t) - drape(p - e.yx, t)) / (2.0 * e.x);
    p += g * 1.2;

    vec2 cell = floor(p);
    vec2 f = fract(p);

    // 2/2 twill: warp over when (i + j) mod 4 < 2
    float over = step(mod(cell.x + cell.y, 4.0), 1.5);

    // thread cross-profiles (round fibres), slightly narrower than the cell
    float warpProf = sin(PI * clamp((f.x - 0.06) / 0.88, 0.0, 1.0));
    float weftProf = sin(PI * clamp((f.y - 0.06) / 0.88, 0.0, 1.0));
    // where a thread dives under, it darkens toward the crossing edges
    float warpDip = mix(0.55 + 0.45 * sin(PI * f.y), 1.0, over);
    float weftDip = mix(1.0, 0.55 + 0.45 * sin(PI * f.x), over);

    // colours
    vec3 kinari = vec3(0.961, 0.953, 0.929);
    vec3 sumi   = vec3(0.090, 0.094, 0.098);
    vec3 shu    = vec3(0.706, 0.278, 0.165);

    // warp: cream with slight per-thread variation
    vec3 warpCol = kinari * (0.90 + 0.08 * hash1(cell.x));

    // weft: charcoal, with a vermilion band that slowly weaves upward
    float j = cell.y;
    float band = 0.5 + 0.5 * sin((j + iTime * 1.2) * 0.085);
    band = smoothstep(0.90, 0.985, band);
    float thin = smoothstep(0.93, 1.0, 0.5 + 0.5 * sin((j + iTime * 1.2) * 0.085 + 2.2));
    vec3 weftCol = mix(sumi * (1.9 + 0.5 * hash1(j + 17.0)), shu, max(band, thin * 0.85));

    // fibre streaks along each thread
    float fibW = 0.96 + 0.04 * sin(f.y * 13.0 + hash1(cell.x) * 30.0);
    float fibF = 0.96 + 0.04 * sin(f.x * 13.0 + hash1(j) * 30.0);

    vec3 warp = warpCol * (0.55 + 0.45 * warpProf) * warpDip * fibW;
    vec3 weft = weftCol * (0.55 + 0.45 * weftProf) * weftDip * fibF;

    // gaps between threads show a little of the thread beneath
    float warpMask = smoothstep(0.0, 0.12, warpProf);
    float weftMask = smoothstep(0.0, 0.12, weftProf);
    vec3 col = over > 0.5
        ? mix(weft * 0.5, warp, warpMask)
        : mix(warp * 0.5, weft, weftMask);
    col = mix(sumi * 0.6, col, max(warpMask, weftMask));

    // soft light across the folds
    vec3 n = normalize(vec3(-g * 2.2, 1.0));
    vec3 L = normalize(vec3(-0.5, 0.6, 0.65));
    float dif = clamp(dot(n, L), 0.0, 1.0);
    col *= 0.45 + 0.75 * dif;
    col += 0.06 * pow(dif, 8.0) * kinari;
    col *= 0.92 + 0.08 * h;

    // anti-aliasing fade at small sizes: blend toward the cloth's average tone
    float px = density / iResolution.y;
    vec3 avg = mix(warpCol, weftCol, 0.5) * (0.55 + 0.6 * dif) * 0.7;
    col = mix(col, avg, smoothstep(0.08, 0.2, px));

    // vignette
    vec2 q = fragCoord / iResolution.xy;
    col *= 0.75 + 0.25 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.25);

    fragColor = vec4(pow(col, vec3(0.95)), 1.0);
}
