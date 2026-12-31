/** Use the same base-level coverage test for primary rays, shadows, and
 * reflection rays. An ignored hit must not shrink the traversal interval. */
float alphaAt(uvec4 t,ivec2 p) {
    int x=border(p.x,int(t.y),t.w&3u);
    int y=border(p.y,int(t.z),(t.w>>2)&3u);
    return unpackUnorm4x8(texels[mapAddress(t,uint(x),uint(y))]).a;
}

float alphaSample(uvec4 t,vec2 uv) {
    vec2 p=vec2(wrapUV(uv.x,t.w&3u),wrapUV(uv.y,(t.w>>2)&3u));
    t=residentMap(t,p,false);
    p*=vec2(t.yz);
    if ((t.w&16u)!=0u) return alphaAt(t,ivec2(floor(p)));
    p-=0.5;
    ivec2 i=ivec2(floor(p));
    vec2 f=fract(p);
    return mix(mix(alphaAt(t,i),alphaAt(t,i+ivec2(1,0)),f.x),
               mix(alphaAt(t,i+ivec2(0,1)),alphaAt(t,i+ivec2(1)),f.x),f.y);
}

float alphaAtHit(int material,uvec4 t,uint base,vec2 bary) {
    float a=s.mapping[material][0].rotationMask.w;
    if (t.y==0u) return a;
    vec4 coord=vertices[base].coordinate*(1.0-bary.x-bary.y)+
        vertices[base+1].coordinate*bary.x+vertices[base+2].coordinate*bary.y;
    return min(1.0,alphaSample(t,mapCoord(material,0,t,coord))*a);
}

float opacity(vec4 sampleHit) {
    if (sampleHit.x<0.0 || (s.options&4u)==0u) return 1.0;
    uint base=uint(sampleHit.w)*3u;
    int material=int(vertices[base].position.w);
    uvec4 t=s.materials[material].maps[0];
    if ((t.w&MAP_BLEND)==0u) return 1.0;
    return alphaAtHit(material,t,base,sampleHit.yz);
}

bool covered(uint base,vec2 bary) {
    int material=int(vertices[base].position.w);
    uvec4 t=s.materials[material].maps[0];
    if ((t.w&MAP_ALPHA)==0u) return true;
    float a=alphaAtHit(material,t,base,bary);
    return (t.w&MAP_BLEND)!=0u ? a>0.0 : a>=s.mapping[material][0].rotationMask.z;
}
