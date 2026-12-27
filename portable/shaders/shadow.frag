in vec3 n;
out vec4 reflected;

// Reuse the directional shadow pass to cache visible surface samples.
// Octahedral normals and square-root RGB565 flux fit in one RGBA8 texel.
vec2 octEncode(vec3 v) {
    v/=max(1e-7,dot(abs(v),vec3(1.0)));
    if(v.z<0.0) v.xy=(1.0-abs(v.yx))*mix(vec2(-1.0),vec2(1.0),greaterThanEqual(v.xy,vec2(0.0)));
    return v.xy*0.5+0.5;
}
void coverageShadow() {
#if (TENON_FEATURES & 32) != 0
    const int bayer[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
    ivec2 cell=ivec2(gl_FragCoord.xy)&ivec2(3);
    float threshold=(float(bayer[cell.x+4*cell.y])+0.5)/16.0;
    if(materialOpacity<threshold) discard;
#endif
}
void main() {
    if(f[12].x<1.5) { maskOnly(); coverageShadow(); reflected=vec4(0.0); return; }
    vec3 normal=normalize(n);
    vec4 base, emission;
    float ao;
    materialAtUV(normal,base,emission,ao);
    coverageShadow();
    // The sample's projected area already includes the sun cosine.
    vec3 flux=(1.0-base.a)*base.rgb*f[34].rgb*(1.0-0.72*clouds)*step(0.01,dot(normal,sun));
    flux+=3.141593*emission.rgb;
    ivec3 rgb=ivec3(0.5+vec3(31.0,63.0,31.0)*sqrt(clamp(flux*0.125,0.0,1.0)));
    int word=(rgb.r<<11)|(rgb.g<<5)|rgb.b;
    reflected=vec4(octEncode(normal),vec2(word>>8,word&255)/255.0);
}
