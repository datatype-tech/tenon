const float PI = 3.141592653589793;
const float FAR = 1e6;

uint hashBits(uint n) {
    n = n*747796405u+2891336453u;
    n = (n+n/65536u)*1597334677u+3812015801u;
    return (n+n/32768u)*668265263u+374761393u;
}

const uint stepKey = 2654435769u;
uint sequence, rng;
float random01() {
    uint value = hashBits(rng);
    rng += stepKey;
    return float(value >> 8u)*(1.0/16777216.0);
}

vec2 disk() {
    float r = sqrt(random01());
    float a = 2.0 * PI * random01();
    return r*vec2(cos(a),sin(a));
}

vec3 localDirection(vec3 normal, vec2 d, float z) {
    vec3 axis = abs(normal.y)<0.99 ? vec3(0,1,0) : vec3(1,0,0);
    vec3 x = normalize(cross(axis, normal));
    return x*d.x + cross(normal,x)*d.y + normal*z;
}

vec3 cosineSample(vec3 n) {
    vec2 v = disk();
    return localDirection(n, v, sqrt(max(0.0,1.0-dot(v,v))));
}

vec3 domeSky(vec3 d,float rough);
vec3 sky(vec3 d) {
    if (s.dome.y>0u) return domeSky(d,0.0);
    float t = pow(abs(d.y),0.55);
    vec3 result = mix(s.horizon.rgb, d.y>0.0 ? s.zenith.rgb : s.ground.rgb, t);
    if (s.lightCount>0 && s.lights[0].position.w == 0.0) {
        float a = max(0.0,-dot(d,s.lights[0].direction.xyz));
        result += s.lights[0].energy.rgb * (0.075*pow(a,24.0)+1.5*pow(a,800.0));
    }
    return result;
}

float noiseCell(vec2 p) {
    ivec2 i = ivec2(floor(p));
    vec2 t = fract(p);
    t = t*t*(3.0-2.0*t);
    uint base = uint(i.x) + uint(i.y)*4099u;
    vec4 h = vec4(hashBits(base),hashBits(base+1u),hashBits(base+4099u),hashBits(base+4100u));
    return mix(mix(h.x,h.y,t.x),mix(h.z,h.w,t.x),t.y)/4294967296.0;
}

vec3 surfaceColor(Material m, vec3 p, vec3 n, vec3 coord) {
    int kind = int(m.surface.z);
    if (kind==0) return m.color.rgb;
    vec3 a = abs(n);
    vec2 uv = a.y>max(a.z,a.x) ? p.xz : (a.x>a.z ? p.zy : p.xy);
    uv *= m.surface.w;
    float value = 0.0;
    if (kind==1) {
        vec2 seam = min(fract(uv), 1.0-fract(uv));
        value = 1.0-smoothstep(0.002,0.009,min(seam.x,seam.y));
        value += 0.1*noiseCell(floor(uv)*1.3);
    } else if (kind==2) {
        /** Growth rings run down the local X axis and wrap around the end grain. */
        vec3 q = coord*m.surface.w;
        float r = length(q.yz+vec2(0.26,-0.17));
        float grain = noiseCell(vec2(q.x*0.7,r*10.0));
        float fine = noiseCell(vec2(q.x*3.0,r*67.0));
        float ring = sin(r*99.0+grain*7.0+sin(q.x*2.0));
        value = 0.08+0.43*grain+0.23*fine+0.21*ring;
    } else if (kind>=4) {
        float a=(p.x+0.43*p.z)*m.surface.w;
        float b=(p.y+0.074*p.x-0.21*p.z)*m.surface.w;
        float base=noiseCell(vec2(a*1.64,b*1.13));
        float detail=noiseCell(vec2(a*6.1+base,b*9.44));
        float grain=noiseCell(vec2(29.0*a+detail,36.0*b));
        float grit=noiseCell(vec2(129.0*a,132.0*b));
        if (kind==5) value=smoothstep(0.22,0.88,base*0.34+detail*0.33+grain*0.19+grit*0.25);
        else {
            float h=fract(1.97*b+0.64*base+0.18*detail+0.06*grain);
            float line=1.0-smoothstep(0.0,0.11,min(h,1.0-h));
            float wash=noiseCell(vec2(4.8*a,0.73*b+0.2*detail));
            value=clamp(0.34*base+0.24*detail+0.24*grain+0.18*grit+0.25*wash-0.15+0.36*line*smoothstep(0.1,0.74,detail),0.0,1.0);
        }
    } else {
        value = 0.6*noiseCell(uv*8.0)+0.4*noiseCell(uv*110.0);
    }
    return mix(m.color.rgb,m.pattern.rgb,clamp(value*m.pattern.w,0.0,1.0));
}

vec3 fresnel(vec3 f0, float c) {
    float x = 1.0-clamp(c,0.0,1.0);
    return f0 + (1.0-f0)*(x*x*x*x*x);
}

/** Cook-Torrance with GGX distribution, correlated Smith visibility
 * and an energy-conserving Lambertian diffuse term. */
vec3 brdf(vec3 n, vec3 v, vec3 l, vec3 color, float metal, float rough, float trans, vec3 f0) {
    vec3 h = normalize(l+v);
    float nv = max(dot(n,v),0.0001);
    float nl = max(dot(n,l),0.0);
    float nh = max(dot(n,h),0.0);
    float alpha = max(0.003,rough*rough);
    float a2 = alpha*alpha;
    float b = nh*nh*(a2-1.0)+1.0;
    float D = a2 / (PI*b*b);
    float G = 0.5/max(1e-5, nl*sqrt(nv*nv*(1.0-a2)+a2)+nv*sqrt(nl*nl*(1.0-a2)+a2));
    vec3 f = fresnel(f0,dot(v,h));
    return ((1.0-f)*(1.0-metal)*(1.0-trans)*color/PI + f*D*G)*nl;
}
