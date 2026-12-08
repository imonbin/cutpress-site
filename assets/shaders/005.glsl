// CUTPRESS shader 005 "Truchet Drift" — トルシェ・タイル：円弧がつながって流れる迷路
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 17351.37); }
void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution.y * 7.0 + vec2(iTime*0.25, iTime*0.1);
    vec2 id = floor(uv), f = fract(uv) - 0.5;
    if(hash(id) > 0.5) f.x = -f.x;
    vec2 c = f - sign(f.x + f.y + 1e-4) * 0.5;
    float d = abs(length(c) - 0.5);
    float ang = atan(c.y, c.x);
    float flow = 0.5 + 0.5*sin(ang*6.0 - iTime*3.0 + (id.x + id.y));
    float ink = smoothstep(0.09, 0.07, d);
    vec3 paper = vec3(0.95, 0.93, 0.88), dark = vec3(0.09, 0.09, 0.10), rust = vec3(0.71, 0.28, 0.16);
    vec3 col = mix(paper, mix(dark, rust, flow*step(0.75, flow)), ink);
    fragColor = vec4(col, 1.0);
}
