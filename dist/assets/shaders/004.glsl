// CUTPRESS shader 004 "Neon Tunnel" — 極座標トンネル：奥へ進むネオンの格子
void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = (2.0*fragCoord - iResolution.xy) / iResolution.y;
    float r = length(uv), a = atan(uv.y, uv.x);
    float z = 0.6 / max(r, 0.001) + iTime*1.5;
    float u = a / 6.2831 * 16.0 + iTime*0.3;
    vec2 g = abs(fract(vec2(u, z)) - 0.5);
    float line = smoothstep(0.06, 0.0, min(g.x, g.y) * r * 3.0);
    vec3 hue = 0.5 + 0.5*cos(6.2831*(z*0.05 + vec3(0.0, 0.33, 0.67)));
    vec3 col = line * hue * smoothstep(0.0, 0.6, r) + vec3(0.9, 0.3, 0.2) * 0.04 / (r + 0.05);
    col *= smoothstep(0.0, 0.25, r);
    fragColor = vec4(col, 1.0);
}
