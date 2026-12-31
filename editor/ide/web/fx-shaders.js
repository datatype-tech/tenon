/** Instanced bounds for analytical ellipsoid integrals in the particle viewport. */
const view=`#version 300 es
precision highp float;
uniform mat3 basis;
uniform vec3 eye;
uniform vec2 size;
uniform float ground;
float focal() { return min(size.x,size.y)*1.63542631; }
`
const corners=`
vec2 corner() {
    return vec2((gl_VertexID&1)*2-1,(gl_VertexID&2)-1);
}
`

export const bounds=view+corners+`
layout(location=0) in vec4 center;
layout(location=1) in vec4 axis;
layout(location=2) in vec4 color;
flat out vec4 p;
flat out vec4 a;
flat out vec4 energy;
void main() {
    p=center;
    a=axis;
    energy=color;
    vec3 c=transpose(basis)*(center.xyz-eye);
    float r=center.w/axis.w;
    vec2 xy=corner();
    if (c.z+r<0.0) xy=vec2(-2.0);
    else if (c.z>r) {
        vec2 d=c.xy/c.z;
        vec2 extent=(1.0+abs(d))*r/(c.z-r);
        xy=(d+xy*extent)*(focal()*2.0/size);
    }
    gl_Position=vec4(xy,0,1);
}
`

const ray=`
vec3 direction() {
    return normalize(basis*vec3(gl_FragCoord.xy-0.5*size,focal()));
}
float plane(vec3 d) {
    if (abs(d.y)<1e-7 || ground< -10000.0) return 1e8;
    float t=(ground-eye.y)/d.y;
    return t>0.0?t:1e8;
}
out vec4 pixel;
`

/** Same quartic kernel and clipping limits as shaders/volume.glsl. */
export const integrate=view+ray+`
flat in vec4 p;
flat in vec4 a;
flat in vec4 energy;
float density(float t,float c) {
    return t*(c*c+t*t*(0.2*t*t-0.6666666667*c));
}
void main() {
    vec3 d=direction();
    float clip=plane(d);
    vec3 v=eye-p.xyz;
    d+=a.xyz*((a.w-1.0)*dot(a.xyz,d));
    v+=a.xyz*((a.w-1.0)*dot(a.xyz,v));
    float inv=1.0/dot(d,d),at=-dot(v,d)*inv;
    vec3 delta=v+d*at;
    float c=1.0-dot(delta,delta)/(p.w*p.w);
    if (c<=0.0) discard;
    float f=sqrt(inv),k=1.0/(f*p.w),s=sqrt(c);
    float lo=max(-s,-at*k),hi=min(s,(clip-at)*k);
    if (lo>=hi) discard;
    float tau=max(0.0,density(hi,c)-density(lo,c))*0.9375*f*abs(energy.w);
    vec3 light=energy.w>0.0?vec3(0.62,0.7,0.82):vec3(1.0);
    pixel=vec4(min(energy.rgb*tau*light,vec3(16384.0)),min(tau,1024.0))/256.0;
}
`

export const screen=view+corners+`
void main() { gl_Position=vec4(corner(),0,1); }
`
export const present=view+ray+`
uniform sampler2D field;
uniform bool grid;
vec3 light(vec4 packedValue) {
    vec4 media=packedValue*256.0;
    return media.rgb*((1.0-exp(-media.a))/max(1e-6,media.a));
}
float line(vec2 coord) {
    vec2 w=max(fwidth(coord),vec2(0.00001));
    vec2 s=abs(fract(coord-0.5)-0.5)/w;
    return max(0.0,1.0-min(s.x,s.y))*clamp(1.5-4.0*max(w.x,w.y),0.0,1.0);
}
vec3 background(vec3 d) {
    vec3 sky=mix(vec3(0.020,0.026,0.042),vec3(0.003,0.005,0.011),smoothstep(0.0,0.35,d.y));
    float t=(max(ground,-9999.0)-eye.y)/(abs(d.y)>1e-6?d.y:1e-6);
    if(ground< -10000.0)t=-eye.y/(abs(d.y)>1e-6?d.y:1e-6);
    vec2 point=(eye+t*d).xz;
    float detail=line(point*4.0);
    float major=line(point);
    if(t<0.0||!grid)return sky;
    float fade=exp(-0.11*length(point)-0.04*t);
    vec3 floorColor=vec3(0.008,0.012,0.022)+vec3(0.038,0.049,0.069)*(0.53*detail+major)*fade;
    return mix(sky,floorColor,clamp(4.0*fade,0.0,1.0));
}
void main() {
    vec2 uv=gl_FragCoord.xy/size;
    vec4 media=texture(field,uv);
    vec3 hdr=background(direction())*exp(-media.a*256.0)+light(media);
    vec3 bloom=vec3(0.0);
    for (int i=0;i<8;++i) {
        float angle=0.785398163*float(i);
        vec2 dir=vec2(cos(angle),sin(angle))/size;
        bloom+=min(light(texture(field,uv+dir*2.0)),vec3(5.0));
        bloom+=0.44*min(light(texture(field,uv+dir*4.7)),vec3(5.0));
    }
    hdr+=0.018*bloom;
    vec3 mapped=hdr*(2.51*hdr+0.03)/(hdr*(2.43*hdr+0.59)+0.14);
    pixel=vec4(pow(clamp(mapped,0.0,1.0),vec3(0.454545)),1.0);
}
`
