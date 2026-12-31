/** Shared by Vulkan and the OpenGL/WebGL forward pass. The same eight
 * texels per probe are packed in native/render/cpu/bake.cpp. */
#ifdef TENON_DOME
vec4 probeFetch(int index) {
    ivec2 p=atlasAddress(index,textureSize(texels,0).x);
    return round(texelFetch(texels,p,0)*255.0);
}
#else
vec4 probeFetch(int index) { return round(unpackUnorm4x8(texels[index])*255.0); }
#endif

vec3 probeRGB(int index) {
    vec4 p=probeFetch(index);
    return p.w==0.0 ? vec3(0.0) : p.xyz*exp2(p.w-136.0);
}

/** See native/render/irradiance.h for the equivalent software kernel. */
vec4 probeLight(vec3 point,vec3 normal) {
#ifdef TENON_DOME
    vec4 origin=f[173], scale=f[174];
    ivec4 grid=ivec4(f[175]);
    grid.x+=int(scale.w)*2048;
    if(effects<2) return vec4(0.0);
#else
    vec4 origin=s.bakedOrigin, scale=s.bakedInverse;
    ivec4 grid=ivec4(s.bakedLayout);
#endif
    if(grid.y==0 || origin.w<=0.0) return vec4(0.0);
    vec3 q=(point-origin.xyz)*scale.xyz;
    vec3 distances=min(q,vec3(grid.yzw)-1.0-q);
    float edge=min(distances.x,min(distances.y,distances.z));
    if(edge<=0.0) return vec4(0.0);
    ivec3 cell=ivec3(floor(q));
    vec3 part=fract(q);
    ivec3 lobes=ivec3(0,2,4)+ivec3(lessThan(normal,vec3(0)));
    vec3 dir=normal*normal;
    vec3 result=vec3(0);
    float sum=0.0;
    for(int mask=0;mask<8;mask++) {
        ivec3 bit=ivec3(mask&1,(mask>>1)&1,mask>>2);
        vec3 w=mix(1.0-part,part,vec3(bit));
        float weight=w.x*w.y*w.z;
        if(weight<=1e-6) continue;
        ivec3 address=cell+bit;
        int start=grid.x+8*(address.x+grid.y*(address.y+grid.z*address.z));
        vec3 d=vec3(bit)-part;
        vec3 reach=mix(probeFetch(start+6).rgb,probeFetch(start+7).rgb,greaterThan(d,vec3(0.0)));
        vec3 gap=abs(d)-reach*(2.0/255.0);
        weight*=clamp(1.3-10.0*max(gap.x,max(gap.y,gap.z)),0.0,1.0);
        d/=scale.xyz;
        float cosine=dot(d,normal)*inversesqrt(dot(d,d)+1e-14);
        float front=clamp(0.55+0.7*cosine,0.0,1.0);
        weight*=front*front;
        if(weight<=1e-7) continue;
        sum+=weight;
        vec3 rgb=probeRGB(start+lobes.x)*dir.x+probeRGB(start+lobes.y)*dir.y+
                 probeRGB(start+lobes.z)*dir.z;
        result+=weight*rgb;
    }
    if(sum<=1e-5) return vec4(0.0);
    float confidence=smoothstep(0.0,1.0,edge)*clamp(20.0*sum,0.0,1.0);
    return vec4(result/sum,confidence*origin.w);
}
