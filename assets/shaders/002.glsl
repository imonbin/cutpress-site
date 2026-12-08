// CUTPRESS shader 002 "Ink Marble" — ノイズのドメインワープ：流れるマーブル模様
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for(int i = 0; i < 5; i++){ v += a*noise(p); p = m*p; a *= 0.5; } return v; }
void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution.y * 2.5;
    float t = iTime*0.12;
    vec2 q = vec2(fbm(uv + t), fbm(uv + vec2(5.2, 1.3) - t));
    vec2 r = vec2(fbm(uv + 3.0*q + vec2(1.7, 9.2) + t*1.5), fbm(uv + 3.0*q + vec2(8.3, 2.8)));
    float f = fbm(uv + 3.5*r);
    vec3 col = mix(vec3(0.94, 0.92, 0.87), vec3(0.10, 0.10, 0.12), smoothstep(0.35, 0.75, f));
    col = mix(col, vec3(0.71, 0.28, 0.16), smoothstep(0.55, 0.95, length(q)) * 0.8);
    col *= 0.85 + 0.15*smoothstep(0.0, 1.0, r.x);
    fragColor = vec4(col, 1.0);
}
