// CUTPRESS shader 006 "Cell Pulse" — ボロノイ：鼓動するように動く細胞
vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution.y * 5.0;
    vec2 i = floor(uv), f = fract(uv);
    float d1 = 8.0, d2 = 8.0; vec2 best = vec2(0.0);
    for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){
        vec2 g = vec2(float(x), float(y)), o = h2(i + g);
        o = 0.5 + 0.45*sin(iTime*0.9 + 6.2831*o);
        float d = length(g + o - f);
        if(d < d1){ d2 = d1; d1 = d; best = i + g; } else if(d < d2){ d2 = d; }
    }
    float edge = smoothstep(0.0, 0.06, d2 - d1);
    vec3 cell = 0.55 + 0.45*cos(6.2831*(h2(best).x + vec3(0.0, 0.15, 0.3)) + iTime*0.2);
    vec3 col = mix(vec3(0.05), cell * (1.0 - d1*0.7), edge);
    fragColor = vec4(col, 1.0);
}
