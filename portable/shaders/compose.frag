in vec2 tex;
out vec4 result;

vec3 offsetFrom(vec2 uv,vec3 p) {
    return positionAt(uv,depthAt(uv))-p;
}
vec3 shorter(vec3 a,vec3 b) {return abs(a.z)<abs(b.z)?a:b;}

// Use the smaller depth difference across each axis to avoid dark halos
// where the background lies directly beside a foreground silhouette.
vec3 surfaceNormal(vec3 p) {
    vec2 u=vec2(1.0/resolution.x,0.0),v=vec2(0.0,1.0/resolution.y);
    vec3 dx=shorter(offsetFrom(tex+u,p),-offsetFrom(tex-u,p));
    vec3 dy=shorter(offsetFrom(tex+v,p),-offsetFrom(tex-v,p));
    vec3 n=cross(dy,dx);
    return n*inversesqrt(max(1e-20,dot(n,n)));
}

// Approximate local diffuse bounce from visible surfaces and integrate
// contact occlusion over a world-space radius. No temporal history is used.
vec3 indirect(vec3 p,vec3 albedo) {
    vec3 n=surfaceNormal(p);
    float footprint=(orthographic?1.0:p.z)/focal;
    float radius=clamp(footprint*24.0,0.18,1.34);
    float pixels=clamp(radius/footprint,2.0,54.0);
    float occlusion=0.0;
    vec3 bounce=vec3(0.0);
    int count=effects>1?16:8;
    vec2 v=vec2(0.8575,0.5145);
    for(int i=0;i<16;i++) {
        if(i==count) break;
        float r=(float(i)+0.62)/float(count);
        vec2 uv=tex+v*(max(1.2,r*r*pixels)/resolution);
        v=mat2(-0.73737,0.67549,-0.67549,-0.73737)*v;
        if(margin(uv)<0.0) continue;
        vec3 d=offsetFrom(uv,p);
        float d2=dot(d,d);
        float falloff=sat(1.0-d2/(radius*radius));
        float cosine=sat((dot(d,n)-0.37*footprint)*inversesqrt(d2+1e-8)-0.04);
        float occluder=cosine*falloff;
        occlusion+=occluder;
        vec3 light=texture(sceneColor,uv).rgb;
        bounce+=light*light*occluder;
    }
    float k=1.0/float(count);
    vec3 gain=vec3(1.0-min(0.62,occlusion*1.56*k))+bounce*(1.24*k);
    if(effects>1) {
        vec3 irradiance=fromSun(p,n);
        if (f[175].y>0.0) {
            vec3 world=eye+p.x*rightDir+p.y*upDir+p.z*forwardDir;
            vec3 q=(world-f[173].xyz)*f[174].xyz;
            vec3 d=min(q,f[175].yzw-1.0-q);
            irradiance*=1.0-f[173].w*smoothstep(0.0,1.0,min(d.x,min(d.y,d.z)));
        }
        // Approximate the receiving diffuse albedo from the lit buffer.
        // Fall off toward saturated highlights and distant fog.
        vec3 reflected=irradiance*albedo*albedo*(0.73*exp(-fog*p.z));
        vec3 direct=albedo*gain;
        return sqrt((direct*direct+reflected)/(1.0+reflected));
    }
    return albedo*gain;
}

void main() {
    float depth=texture(sceneDepth,tex).r;
    gl_FragDepth=depth;
    if(depth>=1.0) {
        vec2 p=(tex-0.5)*resolution/focal;
        vec3 ray=orthographic?forwardDir:normalize(forwardDir+rightDir*p.x+upDir*p.y);
        result=vec4(skyDisplay(ray),1.0);
    } else {
        vec3 p=positionAt(tex,linearDepth(depth));
        vec3 color=texture(sceneColor,tex).rgb;
        result=vec4(indirect(p,color),1.0);
    }
}
