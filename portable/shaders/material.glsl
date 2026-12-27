in vec4 coord;
in vec3 world;
flat in ivec2 surface;
uniform sampler2D paints;
#ifndef TENON_DOME
uniform sampler2D texels;
#endif

vec4 materialRow(int index) { return texelFetch(paints,ivec2(index,surface.x),0); }

// Specialize both depth and color programs. An untextured scene must be
// able to run early depth tests, without a latent discard or atlas lookup.
#ifndef TENON_FEATURES
#define TENON_FEATURES 63
#endif
#if TENON_FEATURES != 0
struct Map {
    ivec2 size;
    vec2 uv;
    int base,flags;
    float strength;
};

Map materialMap(int slot) {
    int column=2+slot*3;
    ivec4 data=ivec4(materialRow(column));
    vec4 prop=materialRow(column+1);
    int flags=int(prop.x);
    vec2 uv=(flags&256)!=0?coord.zw:coord.xy;
    if((flags&128)!=0) {
        vec4 t=materialRow(column+2);
        uv=t.xy+mat2(prop.z,prop.w,-prop.w,prop.z)*(t.zw*uv);
    }
    return Map(data.zw,uv,data.x+8192*data.y,flags,prop.y);
}
float wrap(float v,int flags) {
    if((flags&3)==1) return clamp(v,0.0,1.0);
    if((flags&3)==2) return 1.0-abs(2.0*fract(v*0.5)-1.0);
    return fract(v);
}
int edge(int v,int size,int mode) {
    if((mode&3)!=0) return clamp(v,0,size-1);
    return v<0?size-1:(v>=size?0:v);
}
vec4 lookup(ivec2 p,Map t,bool srgb) {
    int i=t.base+edge(p.x,t.size.x,t.flags)+t.size.x*edge(p.y,t.size.y,t.flags>>2);
    vec4 value=texelFetch(texels,atlasAddress(i,textureSize(texels,0).x),0);
    if(srgb) value.rgb=mix(pow((value.rgb+0.055)/1.055,vec3(2.4)),value.rgb/12.92,
                            lessThanEqual(value.rgb,vec3(0.04045)));
    return value;
}
vec4 layer(Map t,bool srgb) {
    vec2 uv=vec2(wrap(t.uv.x,t.flags),wrap(t.uv.y,t.flags>>2));
    vec2 q=uv*vec2(t.size);
    if((t.flags&16)!=0) return lookup(ivec2(floor(q)),t,srgb);
    q-=0.5;
    ivec2 p=ivec2(floor(q));
    vec2 u=fract(q);
    return mix(mix(lookup(p,t,srgb),lookup(p+ivec2(1,0),t,srgb),u.x),
               mix(lookup(p+ivec2(0,1),t,srgb),lookup(p+ivec2(1),t,srgb),u.x),u.y);
}
void coarser(inout Map t) {
    t.base+=t.size.x*t.size.y;
    t.size=(t.size+1)/2;
}
// The atlas stores each image's full mip chain contiguously, including
// odd edge texels. Compute the footprint before wrapping across a seam.
vec4 filtered(Map t,bool srgb) {
    if((t.flags&16)!=0 || f[12].x<0.5) return layer(t,srgb);
    vec2 q=t.uv*vec2(t.size);
    float span=max(length(dFdx(q)),length(dFdy(q)));
    if(span<=1.0) return layer(t,srgb);
    while(span>=2.0 && (t.size.x>1 || t.size.y>1)) {
        coarser(t);
        span*=0.5;
    }
    vec4 fine=layer(t,srgb);
    if(t.size.x==1 && t.size.y==1) return fine;
    coarser(t);
    return mix(fine,layer(t,srgb),log2(span));
}
#endif
float materialOpacity=1.0;
void maskOnly() {
#if (TENON_FEATURES & 32) != 0
    vec4 meta=materialRow(17);
    if(meta.x<=0.0 && meta.w<0.5) return;
    float alpha=(int(meta.z)&1)!=0?layer(materialMap(0),false).a:1.0;
    if(meta.w>0.5) materialOpacity=clamp(alpha*meta.y,0.0,1.0);
    else if(alpha*meta.y<meta.x) discard;
#endif
}
#if (TENON_FEATURES & 8) != 0
vec3 normalMap(vec3 normal,Map t) {
    vec2 u=dFdx(t.uv),v=dFdy(t.uv);
    vec3 x=dFdx(world),y=dFdy(world);
    float det=u.x*v.y-u.y*v.x;
    vec3 q=filtered(t,false).rgb*2.0-1.0;
    vec3 along=(x*v.y-y*u.y)*sign(det);
    along-=normal*dot(normal,along);
    if(abs(det)<1e-18 || dot(along,along)<1e-22) return normal;
    along=normalize(along);
    vec3 bitangent=cross(normal,along)*sign(det*dot(cross(x,y),normal));
    vec3 n=(along*q.x+bitangent*q.y)*t.strength+normal*q.z;
    return dot(n,n)>1e-12?normalize(n):normal;
}
#endif
void materialAtUV(inout vec3 normal,out vec4 base,out vec4 emission,out float ao) {
    base=materialRow(0);
    emission=materialRow(1);
    ao=1.0;
#if TENON_FEATURES != 0
    vec4 meta=materialRow(17);
    int maps=int(meta.z);
    float alpha=1.0;
#if (TENON_FEATURES & 1) != 0
    if((maps&1)!=0) {
        Map t=materialMap(0);
        vec4 texel=filtered(t,true);
        base.rgb*=texel.rgb;
        if(meta.x>0.0 || meta.w>0.5) alpha=(t.flags&16)!=0 ? texel.a : layer(t,false).a;
    }
#endif
#if (TENON_FEATURES & 2) != 0
    if((maps&2)!=0) {
        vec3 values=filtered(materialMap(1),false).rgb;
        base.w*=values.b;
        emission.w*=values.g;
    }
#endif
#if (TENON_FEATURES & 4) != 0
    if((maps&4)!=0) emission.rgb*=filtered(materialMap(2),true).rgb;
#endif
#if (TENON_FEATURES & 8) != 0
    if((maps&8)!=0) normal=normalMap(normal,materialMap(3));
#endif
#if (TENON_FEATURES & 16) != 0
    if((maps&16)!=0) {
        Map t=materialMap(4);
        ao=mix(1.0,filtered(t,false).r,t.strength);
    }
#endif
#if (TENON_FEATURES & 32) != 0
    if(meta.w>0.5) materialOpacity=clamp(alpha*meta.y,0.0,1.0);
    else if(alpha*meta.y<meta.x) discard;
#endif
#endif
}
