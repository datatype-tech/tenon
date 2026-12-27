#ifdef GL_ES
precision highp float;
precision highp int;
precision highp sampler2D;
#endif
uniform vec4 f[173];
#define eye f[0].xyz
#define orthographic (f[0].w>0.5)
#define forwardDir f[1].xyz
#define focal f[1].w
#define rightDir f[2].xyz
#define upDir f[3].xyz
#define resolution vec2(f[2].w, f[3].w)
#define zenith f[4].xyz
#define climate int(f[4].w)
#define horizon f[5].xyz
#define fog f[5].w
#define ground f[6].xyz
#define flash f[6].w
#define sun f[7].xyz
#define clouds f[7].w
#define time f[8].x
#define wind f[8].y
#define lightCount int(f[8].z)
#define wakeCount int(f[8].w)
// Packed offsets are linear. The host selects 2048 or 4096 columns.
ivec2 atlasAddress(int i,int width) {
    return width==4096 ? ivec2(i&4095,i>>12) : ivec2(i&2047,i>>11);
}
float sat(float x) { return clamp(x,0.0,1.0); }

vec3 lightProjection(vec3 p) {
    vec3 q=p-f[11].xyz;
    return vec3(dot(q,f[9].xyz),dot(q,f[10].xyz),-dot(q,sun)*f[10].w);
}

float hash(vec2 p) {
    vec3 q=fract(vec3(p.xyx)*vec3(0.1031,0.11369,0.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
float noise2d(vec2 p) {
    vec2 i=floor(p),a=fract(p);
    vec2 u=a*a*(3.0-2.0*a);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
               mix(hash(i+vec2(0,1)),hash(i+vec2(1)),u.x),u.y);
}
#define dayFactor f[14].z
vec3 sunTint() {
    if(f[15].w>=0.0) return f[15].rgb;
    return climate==2 ? vec3(1.0,0.61,0.27) : vec3(0.83,0.91,1.0);
}
vec3 atmosphere(vec3 d,bool disc) {
    float lift=sqrt(sat(d.y));
    vec3 sky=mix(horizon,zenith,sat(lift*1.3));
    if(climate==0) return mix(sky,ground,sat(-d.y*3.0));
    if(climate==8) {
        vec2 uv=d.xy/(0.4+abs(d.z));
        float star=smoothstep(0.991,1.0,hash(floor(uv*225.0)));
        return sky+star*lift*(1.0-smoothstep(0.0,0.51,length(fract(uv*225.0)-0.5)));
    }
    if(f[15].w>0.0 && d.y>0.0) {
        vec2 uv=d.xz*312.0/(1.0+d.y);
        float star=smoothstep(0.977,1.0,hash(floor(uv)));
        sky+=vec3(0.69,0.85,1.0)*f[15].w*star*lift*(1.0-smoothstep(0.0,0.31,length(fract(uv)-0.5)));
    }
    float k=1.0-sat(dot(d,sun));
    float glow=0.22/(1.0+16.0*k)+0.71/(1.0+460.0*k)+1.2/(1.0+2130.0*k);
    sky+=sunTint()*glow*(1.0-clouds);
    if(disc && d.y>0.0) {
        vec2 uv=d.xz*vec2(3.3,5.7)/(0.18+d.y)+vec2(0.009*wind*time,0.0);
        float a=0.6*noise2d(uv)+0.27*noise2d(2.7*uv)+0.13*noise2d(6.0*uv);
        float amount=smoothstep(0.49,0.71,a+0.27*clouds)*sat(4.2*lift);
        vec3 cloud=mix(horizon,zenith,0.25)*(1.44-0.86*a)+sunTint()*glow*0.7*(1.0-clouds);
        sky=mix(sky,cloud,amount*0.87);
        vec3 discColor=f[15].w<0.0?vec3(1.4,1.2,0.99):sunTint()*2.8;
        sky+=discColor*(1.0-smoothstep(0.00037,0.00048,k))*(1.0-clouds);
    }
    return sky+vec3(0.21,0.32,0.48)*flash;
}
