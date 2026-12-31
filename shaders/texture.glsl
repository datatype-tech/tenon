layout(std430, set=0, binding=5) readonly buffer Atlas { uint texels[]; };

float wrapUV(float u, uint mode) {
    if (mode==1) return clamp(u,0.0,1.0);
    if (mode==2) return 1.0-abs(2.0*fract(0.5*u)-1.0);
    return fract(u);
}

int border(int i,int size,uint mode) {
    if (mode!=0) return clamp(i,0,size-1);
    return i<0 ? size-1 : (i>=size ? 0 : i);
}

bool tiledMap(uvec4 t) {
    return (t.w&0x10000000u)!=0u && max(t.y,t.z)>64u;
}
uint mapHeader(uvec4 t) {
    return (t.w>>30u)&1u;
}
uint mapAddress(uvec4 t,uint x,uint y) {
    if (!tiledMap(t)) return t.x+t.y*y+x;
    uint page=texels[t.x+mapHeader(t)+x/64u+((t.y+63u)/64u)*(y/64u)];
    uint scale=1u<<(page>>28u);
    uint u=x/scale,v=y/scale;
    uint stride=min(64u,(t.y+scale-1u)/scale-u/64u*64u);
    return (page&0x0fffffffu)+u%64u+stride*(v%64u);
}

vec3 fetchPixel(uvec4 image,ivec2 p,bool srgb) {
    int x=border(p.x,int(image.y),image.w&3u);
    int y=border(p.y,int(image.z),(image.w>>2)&3u);
    vec3 color=unpackUnorm4x8(texels[mapAddress(image,uint(x),uint(y))]).rgb;
    if (!srgb) return color;
    return mix(pow((color+0.055)/1.055,vec3(2.4)),color/12.92,lessThanEqual(color,vec3(0.04045)));
}

uvec4 coarser(uvec4 image) {
    image.x+=tiledMap(image) ? mapHeader(image)+((image.y+63u)/64u)*((image.z+63u)/64u) : image.y*image.z;
    image.yz=(image.yz+1u)/2u;
    return image;
}

uvec4 residentMap(uvec4 t,vec2 uv,bool report) {
    if (tiledMap(t)) {
        ivec2 p=ivec2(uv*vec2(t.yz));
        uint x=uint(border(p.x,int(t.y),t.w&3u));
        uint y=uint(border(p.y,int(t.z),(t.w>>2)&3u));
        uint k=x/64u+((t.y+63u)/64u)*(y/64u);
        if (report && mapHeader(t)!=0u) {
            uint id=texels[t.x]+k;
            atomicOr(s.pageFeedback[id>>5u],1u<<(id&31u));
        }
        uint page=texels[t.x+mapHeader(t)+k];
        for (uint i=0u;i<(page>>28u);++i) t=coarser(t);
    }
    return t;
}

vec3 mipLevel(uvec4 image,vec2 uv,bool srgb) {
    vec2 normalized=vec2(wrapUV(uv.x,image.w&3u),wrapUV(uv.y,(image.w>>2)&3u));
    image=residentMap(image,normalized,true);
    vec2 pixel=normalized*vec2(image.yz);
    if ((image.w&16u)!=0u) return fetchPixel(image,ivec2(floor(pixel)),srgb);
    pixel-=0.5;
    ivec2 i=ivec2(floor(pixel));
    vec2 t=fract(pixel);
    vec3 top=mix(fetchPixel(image,i,srgb),fetchPixel(image,i+ivec2(1,0),srgb),t.x);
    vec3 bottom=mix(fetchPixel(image,i+ivec2(0,1),srgb),fetchPixel(image,i+ivec2(1),srgb),t.x);
    return mix(top,bottom,t.y);
}


vec2 uvVector(Mapping op,vec2 q) {
    vec2 r=op.rotationMask.xy;
    return mat2(r,vec2(-r.y,r.x))*(q*op.uv.zw);
}

vec2 mapCoord(int index,int slot,uvec4 t,vec4 coord) {
    vec2 uv=(t.w&MAP_UV1)!=0u ? coord.zw : coord.xy;
    if ((t.w&MAP_TRANSFORM)==0u) return uv;
    Mapping op=s.mapping[index][slot];
    return op.uv.xy+uvVector(op,uv);
}

#include "footprint.glsl"

vec3 sampleMap(int index,int slot,uvec4 t,vec4 coord,MapCone cone,bool srgb) {
    vec2 center=mapCoord(index,slot,t,coord);
    if ((t.w&16u)!=0u) return mipLevel(t,center,srgb);
    FilterPath path=texturePath(index,slot,t,cone);
    float span=path.width;
    while (span>=2.0 && (t.y>1u || t.z>1u)) {
        t=coarser(t);
        span*=.5;
    }
    float blend=t.y==1u && t.z==1u ? 0. : log2(max(1.,span));
    vec3 result=vec3(0);
    for (int i=0;i<path.count;i++) {
        vec2 uv=center+path.delta*(float(i)+.5-.5*float(path.count));
        vec3 c=mipLevel(t,uv,srgb);
        if (blend>0.) c=mix(c,mipLevel(coarser(t),uv,srgb),blend);
        result+=c;
    }
    return result/float(path.count);
}

float strength(uvec4 image) {
    return (image.w&32u)!=0u ? float((image.w>>8)&65535u)/1024.0 : 1.0;
}

float occlusion(int index,uvec4 t,vec4 coord,MapCone footprint) {
    if (t.y==0u) return 1.0;
    return 1.0-strength(t)*(1.0-sampleMap(index,4,t,coord,footprint,false).x);
}

Material sampleMaterial(int index,vec4 uv,MapCone footprint,float variance) {
    Material m=s.materials[index];
    if (m.maps[0].y!=0) m.color.rgb*=sampleMap(index,0,m.maps[0],uv,footprint,true);
    if (m.maps[1].y!=0) {
        vec3 data=sampleMap(index,1,m.maps[1],uv,footprint,false);
        m.color.w*=data.b;
        m.emission.w*=data.g;
    }
    if (m.maps[2].y!=0) m.emission.rgb*=sampleMap(index,2,m.maps[2],uv,footprint,true);
    if (variance>0.) {
        float a=m.emission.w*m.emission.w;
        m.emission.w=sqrt(sqrt(mix(a*a,1.,variance)));
    }
    return m;
}
