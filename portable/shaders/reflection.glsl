// Intersect a shallow reflection ray with the visible opaque depth buffer.
// Reject gaps rather than dragging distant silhouettes onto the water.
vec4 reflected(vec3 p,vec3 d) {
    float t=0.033,prev=t;
    int steps=effects>1?22:13;
    for(int i=0;i<22;i++) {
        if(i==steps) break;
        t=t*(effects>1?1.294:1.535)+0.071;
        vec3 q=p+t*d;
        if(q.z<nearPlane) break;
        vec2 uv=projected(q);
        if(margin(uv)<0.0) break;
        float gap=q.z-depthAt(uv);
        if(gap>=0.0) {
            float a=prev,b=t;
            for(int j=0;j<4;j++) {
                float mid=(a+b)*0.5;
                vec3 r=p+d*mid;
                if(r.z<depthAt(projected(r))) a=mid;
                else b=mid;
            }
            q=p+b*d;
            uv=projected(q);
            float error=abs(q.z-depthAt(uv));
            float width=0.08+0.009*q.z+0.055*b;
            float confidence=(1.0-smoothstep(width*0.26,width,error))*smoothstep(0.0,0.072,margin(uv));
            confidence*=smoothstep(0.07,0.35,b)*(1.0-smoothstep(19.0,43.0,b));
            return vec4(texture(sceneColor,uv).rgb,confidence);
        }
        prev=t;
    }
    return vec4(0.0);
}

float transmission(vec3 p,vec3 ray,vec3 attenuation,inout vec3 color) {
    vec2 uv=projected(p);
    float gap=max(0.0,depthAt(uv)-p.z);
    vec2 sampleUV=projected(p+ray*min(1.28,gap/max(0.15,ray.z)));
    float submerged=depthAt(sampleUV)-p.z;
    if(margin(sampleUV)<0.0 || submerged<0.0) {
        sampleUV=uv;
        submerged=gap;
    }
    float path=submerged/max(0.26,ray.z);
    vec3 transmittance=exp(-attenuation*path);
    vec3 bottom=texture(sceneColor,sampleUV).rgb;
    vec3 bed=positionAt(sampleUV,p.z+submerged);
    vec2 stone=eye.xz+rightDir.xz*bed.x+upDir.xz*bed.y+forwardDir.xz*bed.z;
    float u=noise2d(stone*vec2(1.86,2.09)+time*vec2(-0.4,0.46));
    float v=noise2d(stone.yx*vec2(2.4,2.62)-time*vec2(0.3,0.51));
    stone+=vec2(0.37*u,0.31*v);
    float l=sin(stone.x*5.2+stone.y*3.1+time*2.9)+sin(stone.y*7.1-time*3.5)
            +0.65*sin(stone.x*9.3-stone.y*3.74-time*1.6);
    float caustic=1.0+(0.67*exp(-9.0*l*l)-0.10)*smoothstep(0.1,1.0,path)*(1.0-clouds);
    if(p.z+submerged<farPlane*0.97) color=mix(color,bottom*caustic,transmittance);
    return 1.0-smoothstep(0.0,0.25,gap);
}
