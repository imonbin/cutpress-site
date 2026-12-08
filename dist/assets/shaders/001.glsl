// CUTPRESS shader 001 "Melt Orbs" — レイマーチング：溶け合う3つの球
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b-a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0-h); }
float map(vec3 p){
    float t = iTime*0.8;
    float d = length(p - vec3(sin(t)*0.9, cos(t*1.3)*0.4, 0.0)) - 0.55;
    d = smin(d, length(p - vec3(cos(t*0.7)*0.8, sin(t*0.9)*0.6, sin(t)*0.4)) - 0.45, 0.45);
    d = smin(d, length(p - vec3(0.0, sin(t*1.7)*0.7, cos(t*0.6)*0.5)) - 0.4, 0.45);
    return d;
}
vec3 nrm(vec3 p){ vec2 e = vec2(0.001, 0.0); return normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx))); }
void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = (2.0*fragCoord - iResolution.xy) / iResolution.y;
    vec3 ro = vec3(0.0, 0.0, 3.2), rd = normalize(vec3(uv, -1.6));
    float t = 0.0; bool hit = false;
    for(int i = 0; i < 80; i++){ float d = map(ro + rd*t); if(d < 0.001){ hit = true; break; } t += d; if(t > 8.0) break; }
    vec3 col = mix(vec3(0.05,0.05,0.07), vec3(0.16,0.10,0.09), uv.y*0.5+0.5);
    if(hit){
        vec3 p = ro + rd*t, n = nrm(p), l = normalize(vec3(0.6, 0.8, 0.5));
        float dif = max(dot(n, l), 0.0), fre = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
        vec3 base = 0.5 + 0.5*cos(6.2831*(n.y*0.3 + vec3(0.0, 0.33, 0.67)) + iTime*0.3);
        col = base*(0.15 + 0.85*dif) + fre*vec3(1.0, 0.55, 0.35) + pow(max(dot(reflect(-l, n), -rd), 0.0), 40.0);
    }
    fragColor = vec4(pow(col, vec3(0.4545)), 1.0);
}
