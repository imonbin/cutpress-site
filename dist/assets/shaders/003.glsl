// CUTPRESS shader 003 "Mirror Bloom" — 万華鏡：12回対称で回る幾何学の花
#define PI 3.14159265
void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = (2.0*fragCoord - iResolution.xy) / iResolution.y;
    float a = atan(uv.y, uv.x), r = length(uv);
    float seg = PI / 6.0;
    a = mod(a + iTime*0.1, 2.0*seg); a = abs(a - seg);
    vec2 p = vec2(cos(a), sin(a)) * r;
    vec3 col = vec3(0.0);
    for(int i = 0; i < 4; i++){
        p = abs(p*1.6 - vec2(0.55, 0.25)) ;
        float d = abs(length(p) - 0.5 + 0.1*sin(iTime + float(i)));
        col += (0.012 / d) * (0.5 + 0.5*cos(vec3(0.0, 2.0, 4.0) + float(i)*0.9 + iTime*0.4));
    }
    col *= smoothstep(1.5, 0.2, r);
    fragColor = vec4(1.0 - exp(-col*1.4), 1.0);
}
