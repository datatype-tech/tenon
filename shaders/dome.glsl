/** HDR panoramas use the material atlas and the same sampling convention as
 * native/render/dome.h. Interpolate linear light, never the RGBE exponent. */
vec3 domeLocal(vec3 d) {
    vec2 a=s.domeControl.xy;
    return vec3(a.x*d.x+a.y*d.z,d.y,a.x*d.z-a.y*d.x);
}
vec2 domeUV(vec3 d) {
    vec3 p=domeLocal(d);
    float u=p.x==0.0 && p.z==0.0 ? 0.5 : atan(p.x,-p.z)/(2.0*PI)+0.5;
    return vec2(fract(u),acos(clamp(p.y,-1.0,1.0))/PI);
}
vec3 domeRead(uvec3 t,ivec2 p) {
    int x=border(p.x,int(t.y),0u);
    int y=clamp(p.y,0,int(t.z)-1);
    uint rgbe=texels[t.x+uint(y)*t.y+uint(x)];
    return rgbe==0u ? vec3(0.0) :
        (unpackUnorm4x8(rgbe).rgb*255.0+0.5)*exp2(float(rgbe>>24u)-136.0);
}
vec3 domeLevel(uvec3 t,vec2 uv) {
    vec2 p=uv*vec2(t.yz)-0.5;
    ivec2 i=ivec2(floor(p));
    vec2 f=fract(p);
    vec3 a=mix(domeRead(t,i),domeRead(t,i+ivec2(1,0)),f.x);
    vec3 b=mix(domeRead(t,i+ivec2(0,1)),domeRead(t,i+ivec2(1)),f.x);
    return mix(a,b,f.y);
}
uvec3 domeNext(uvec3 t) {
    return uvec3(t.x+t.y*t.z,(t.yz+1u)/2u);
}
vec3 domeSky(vec3 dir,float rough) {
    vec2 uv=domeUV(dir);
    uvec3 t=s.dome.xyz;
    float level=log2(1.0+0.22*float(t.y)*rough*rough);
    for (int i=0;i<int(level);i++) t=domeNext(t);
    vec3 c=domeLevel(t,uv);
    if (fract(level)>0.0 && floor(level)<s.domeControl.w)
        c=mix(c,domeLevel(domeNext(t),uv),fract(level));
    return c*s.domeControl.z;
}
vec3 domeIrradiance(vec3 n) {
    vec3 p=domeLocal(n);
    float b[9]=float[9](1.0,p.x,p.y,p.z,p.x*p.y,p.y*p.z,
                        3.0*p.y*p.y-1.0,p.x*p.z,p.x*p.x-p.z*p.z);
    vec3 sum=vec3(0.0);
    for(int i=0;i<9;i++) sum+=s.diffuseSH[i].rgb*b[i];
    return max(sum,vec3(0.0))*s.domeControl.z;
}

const float oneCDF=16777216.0;
uint domeBin(uint start,uint n,float u,out float jitter) {
    uint lo=0u,hi=n-1u,value=uint(u*oneCDF);
    while (lo<hi) {
        uint mid=(lo+hi)/2u;
        if (texels[start+mid]>value) hi=mid;
        else lo=mid+1u;
    }
    uint a=lo>0u ? texels[start+lo-1u] : 0u;
    jitter=(float(value-a)+0.5)/float(texels[start+lo]-a);
    return lo;
}
float domeMass(uint start,uint i) {
    uint a=i>0u ? texels[start+i-1u] : 0u;
    return float(texels[start+i]-a)/oneCDF;
}
vec3 sampleDome(vec3 n,out float weight) {
    uint w=s.dome.y,h=s.dome.z,rows=s.dome.w;
    float u=random01()*2.0;
    float v=random01();
    vec3 d;
    uint i,j;
    float r;
    if (u<1.0) {
        float a,b;
        j=domeBin(rows,h,v,b);
        i=domeBin(rows+h+j*w,w,u,a);
        float theta=PI*(float(j)+b)/float(h);
        float phi=2.0*PI*((float(i)+a)/float(w)-0.5);
        r=sin(theta);
        float x=sin(phi)*r,z=-cos(phi)*r;
        vec2 c=s.domeControl.xy;
        d=vec3(c.x*x-c.y*z,cos(theta),c.x*z+c.y*x);
    } else {
        float rad=sqrt(u-1.0),phi=2.0*PI*v;
        d=localDirection(n,rad*vec2(cos(phi),sin(phi)),sqrt(max(0.0,1.0-rad*rad)));
        vec2 uv=domeUV(d);
        i=min(w-1u,uint(uv.x*float(w)));
        j=min(h-1u,uint(uv.y*float(h)));
        r=sin(PI*uv.y);
    }
    float pdf=domeMass(rows,j)*domeMass(rows+h+j*w,i)*float(w*h)/(2.0*PI*PI*max(r,1e-7));
    float cosine=max(0.0,dot(n,d))/PI;
    weight=2.0*cosine/max(1e-12,pdf+cosine);
    return d;
}
