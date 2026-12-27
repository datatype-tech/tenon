#define TENON_DOME
uniform sampler2D texels;
bool hasDome() { return f[162].z>0.0; }
vec3 domeLocal(vec3 d) {
    vec2 a=f[163].xy;
    return vec3(a.x*d.x+a.y*d.z,d.y,a.x*d.z-a.y*d.x);
}
vec3 domeFetch(ivec3 t,ivec2 p) {
    int x=p.x<0 ? t.y-1 : (p.x>=t.y ? 0 : p.x);
    int i=t.x+t.y*clamp(p.y,0,t.z-1)+x;
    vec4 v=texelFetch(texels,atlasAddress(i,textureSize(texels,0).x),0)*255.0;
    return v.a<0.5 ? vec3(0.0) : (v.rgb+0.5)*exp2(round(v.a)-136.0);
}
vec3 domeLevel(ivec3 t,vec2 uv) {
    vec2 p=uv*vec2(t.yz)-0.5;
    ivec2 i=ivec2(floor(p));
    vec2 a=fract(p);
    return mix(mix(domeFetch(t,i),domeFetch(t,i+ivec2(1,0)),a.x),
               mix(domeFetch(t,i+ivec2(0,1)),domeFetch(t,i+ivec2(1)),a.x),a.y);
}
ivec3 domeNext(ivec3 t) { return ivec3(t.x+t.y*t.z,(t.yz+1)/2); }
vec3 domeRadiance(vec3 d,float rough) {
    vec3 p=domeLocal(d);
    float u=p.x==0.0 && p.z==0.0 ? 0.5 : atan(p.x,-p.z)*0.159154943+0.5;
    vec2 uv=vec2(fract(u),acos(clamp(p.y,-1.0,1.0))*0.318309886);
    ivec4 m=ivec4(f[162]);
    ivec3 t=ivec3(m.x+m.y*2048,m.zw);
    float lod=log2(1.0+0.22*float(m.z)*rough*rough);
    for(int k=0;k<int(lod);k++) t=domeNext(t);
    vec3 c=domeLevel(t,uv);
    if (fract(lod)>0.0 && floor(lod)<f[163].w)
        c=mix(c,domeLevel(domeNext(t),uv),fract(lod));
    return c*f[163].z;
}
vec3 domeDisplay(vec3 d,float rough) {
    vec3 c=domeRadiance(d,rough);
    return sqrt(c/(0.81+c));
}
vec3 skyDisplay(vec3 ray) {
    if (hasDome() && climate==0) return domeDisplay(ray,0.0);
    return atmosphere(ray,true);
}
vec3 domeDiffuse(vec3 n) {
    vec3 p=domeLocal(n);
    vec3 c=f[164].rgb+f[165].rgb*p.x+f[166].rgb*p.y+f[167].rgb*p.z;
    c+=f[168].rgb*p.x*p.y+f[169].rgb*p.y*p.z+f[170].rgb*(3.0*p.y*p.y-1.0);
    c+=f[171].rgb*p.x*p.z+f[172].rgb*(p.x*p.x-p.z*p.z);
    return max(c,vec3(0.0))*f[163].z;
}
