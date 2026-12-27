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

vec3 fetchPixel(uvec4 image,ivec2 p,bool srgb) {
    int x=border(p.x,int(image.y),image.w&3u);
    int y=border(p.y,int(image.z),(image.w>>2)&3u);
    vec3 color=unpackUnorm4x8(texels[image.x+image.y*uint(y)+uint(x)]).rgb;
    if (!srgb) return color;
    return mix(pow((color+0.055)/1.055,vec3(2.4)),color/12.92,lessThanEqual(color,vec3(0.04045)));
}

vec3 mipLevel(uvec4 image,vec2 uv,bool srgb) {
    vec2 normalized=vec2(wrapUV(uv.x,image.w&3u),wrapUV(uv.y,(image.w>>2)&3u));
    vec2 pixel=normalized*vec2(image.yz);
    if ((image.w&16u)!=0u) return fetchPixel(image,ivec2(floor(pixel)),srgb);
    pixel-=0.5;
    ivec2 i=ivec2(floor(pixel));
    vec2 t=fract(pixel);
    vec3 top=mix(fetchPixel(image,i,srgb),fetchPixel(image,i+ivec2(1,0),srgb),t.x);
    vec3 bottom=mix(fetchPixel(image,i+ivec2(0,1),srgb),fetchPixel(image,i+ivec2(1),srgb),t.x);
    return mix(top,bottom,t.y);
}

uvec4 coarser(uvec4 image) {
    image.x+=image.y*image.z;
    image.yz=(image.yz+1u)/2u;
    return image;
}

vec3 sampleImage(uvec4 image,vec2 uv,float footprint,bool srgb) {
    float span=footprint*sqrt(float(image.y)*float(image.z));
    if ((image.w&16u)!=0u || span<=1.0) return mipLevel(image,uv,srgb);
    while (span>=2.0 && (image.y>1u || image.z>1u)) {
        image=coarser(image);
        span*=0.5;
    }
    vec3 fine=mipLevel(image,uv,srgb);
    if (image.y==1u && image.z==1u) return fine;
    return mix(fine,mipLevel(coarser(image),uv,srgb),log2(span));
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

vec3 sampleMap(int index,int slot,uvec4 t,vec4 coord,vec2 footprint,bool srgb) {
    float span=(t.w&MAP_UV1)!=0u ? footprint.y : footprint.x;
    if ((t.w&MAP_TRANSFORM)!=0u) {
        vec2 scale=s.mapping[index][slot].uv.zw;
        span*=sqrt(abs(scale.x*scale.y));
    }
    return sampleImage(t,mapCoord(index,slot,t,coord),span,srgb);
}

float strength(uvec4 image) {
    return (image.w&32u)!=0u ? float((image.w>>8)&65535u)/1024.0 : 1.0;
}

float occlusion(int index,uvec4 t,vec4 coord,vec2 footprint) {
    if (t.y==0u) return 1.0;
    return 1.0-strength(t)*(1.0-sampleMap(index,4,t,coord,footprint,false).x);
}

Material sampleMaterial(int index,vec4 uv,vec2 footprint) {
    Material m=s.materials[index];
    if (m.maps[0].y!=0) m.color.rgb*=sampleMap(index,0,m.maps[0],uv,footprint,true);
    if (m.maps[1].y!=0) {
        vec3 data=sampleMap(index,1,m.maps[1],uv,footprint,false);
        m.color.w*=data.b;
        m.emission.w*=data.g;
    }
    if (m.maps[2].y!=0) m.emission.rgb*=sampleMap(index,2,m.maps[2],uv,footprint,true);
    return m;
}
