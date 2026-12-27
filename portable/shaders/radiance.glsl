uniform sampler2D shadowMap;
uniform sampler2D fluxMap;

vec3 octNormal(vec2 value) {
    vec2 xy=value*2.0-1.0;
    vec3 n=vec3(xy,1.0-dot(abs(xy),vec2(1.0)));
    float t=max(0.0,-n.z);
    n.xy-=mix(vec2(-t),vec2(t),greaterThanEqual(n.xy,vec2(0.0)));
    return normalize(n);
}
vec3 flux565(vec2 value) {
    ivec2 bytes=ivec2(value*255.0+0.5);
    int word=(bytes.x<<8)|bytes.y;
    vec3 flux=vec3(word>>11,(word>>5)&63,word&31)/vec3(31.0,63.0,31.0);
    return 8.0*flux*flux;
}

// Gather a diffuse bounce from the light's view, including geometry that
// is outside the camera frustum. Samples are distributed uniformly along
// the radius. Their weights include the polar Jacobian and both cosines.
vec3 fromSun(vec3 p,vec3 normal) {
    if(f[9].w<0.5) return vec3(0.0);
    vec3 position=eye+p.x*rightDir+p.y*upDir+p.z*forwardDir;
    vec3 n=normal.x*rightDir+normal.y*upDir+normal.z*forwardDir;
    vec3 projectedLight=0.5+0.5*lightProjection(position);
    float fade=smoothstep(0.0,0.055,margin(projectedLight.xy));
    if(fade<0.001) return vec3(0.0);
    float texel=f[11].w;
    vec3 u=normalize(f[9].xyz),v=normalize(f[10].xyz);
    vec2 extent=vec2(textureSize(fluxMap,0));
    vec2 center=projectedLight.xy*extent;
    float radius=clamp(0.115*p.z+0.92,1.15,3.8);
    vec2 turn=vec2(0.8,0.6);
    vec3 irradiance=vec3(0.0);
    for(int i=0;i<16;i++) {
        float r=(float(i)+0.63)/16.0;
        vec2 xy=floor(center+turn*(r*radius/texel));
        turn=mat2(-0.73737,0.67549,-0.67549,-0.73737)*turn;
        if(any(lessThan(xy,vec2(0.0)))||any(greaterThanEqual(xy,extent))) continue;
        float d=texelFetch(shadowMap,ivec2(xy),0).r;
        if(d>=1.0) continue;
        vec2 offset=(xy+0.5-center)*texel;
        vec3 dir=offset.x*u+offset.y*v+sun*(2.0*(projectedLight.z-d)/f[10].w);
        float d2=dot(dir,dir);
        float c=dot(dir,n)-0.8*texel;
        if(c<=0.0 || d2>radius*radius) continue;
        vec4 source=texelFetch(fluxMap,ivec2(xy),0);
        float b=max(0.0,-dot(dir,octNormal(source.xy)));
        float edge=sat(1.0-d2/(radius*radius));
        float weight=2.0*r*radius*radius*c*b*edge;
        irradiance+=flux565(source.zw)*min(1.7,weight/max(1e-5,d2*(d2+0.025)));
    }
    return min(vec3(1.25),irradiance*(fade/16.0));
}
