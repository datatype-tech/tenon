// Clip the visible view ray to the range sphere and the forward half
// cone. Work in view distance, with opaque and water depth as the far end.
float shaft(vec3 origin, vec3 ray, float stop, int slot) {
    vec4 lamp=f[slot], axis=f[slot+1], cone=f[slot+3];
    vec3 m=origin-lamp.xyz;
    float b=dot(m,ray), q=dot(m,m), h=dot(m,axis.xyz), v=dot(ray,axis.xyz);
    float outer=lamp.w==2.0?cone.y:0.0;
    float closest=max(0.0,q-b*b);
    float disc=axis.w-closest;
    if(disc<=0.0) return 0.0;
    float lo=max(nearPlane,-b-sqrt(disc)), hi=min(stop,-b+sqrt(disc));
    if(lo>=hi) return 0.0;
    if(outer>0.0) {
        if(v>0.0) lo=max(lo,-h/v);
        else if(v<0.0) hi=min(hi,-h/v);
        else if(h<=0.0) return 0.0;
        float k=outer*outer;
        float a=v*v-k, l=h*v-k*b, c=h*h-k*q;
        float d=l*l-a*c;
        if(abs(a)<1e-6) {
            if(l>0.0) lo=max(lo,-0.5*c/l);
            else if(l<0.0) hi=min(hi,-0.5*c/l);
            else if(c<0.0) return 0.0;
        } else if(d<=0.0) {
            if(a<0.0) return 0.0;
        } else {
            float center=-l/a, span=sqrt(d)/abs(a);
            if(a<0.0) {
                lo=max(lo,center-span);
                hi=min(hi,center+span);
            } else if(v>0.0) lo=max(lo,center+span);
            else hi=min(hi,center-span);
        }
        if(lo>=hi) return 0.0;
    }
    float spread=f[slot+2].w;
    float radius=sqrt(closest+max(0.04,spread*spread));
    float first=(lo+b)/(radius+abs(lo+b));
    float stepU=((hi+b)/(radius+abs(hi+b))-first)*0.25;
    float sum=0.0;
    for(int i=0;i<4;i++) {
        float u=first+(float(i)+0.5)*stepU, t=1.0-abs(u);
        float x=radius*u/t, at=x-b, r2=max(1e-6,closest+x*x), r=sqrt(r2);
        float spot=outer>0.0?smoothstep(outer,cone.x,(h+v*at)/r):1.0;
        float edge=sat(1.0-r2/axis.w);
        float p=max(0.4356,1.1156+0.68*x/r);
        float trans=exp(-fog*(r+max(0.0,at-cone.w)));
        sum+=(edge*edge*spot*trans)/(p*sqrt(p)*(t*t+u*u));
    }
    return 0.070377*sum*stepU*fog*cone.z/radius;
}

vec3 scattering(vec3 color, vec2 uv, float z) {
    vec2 xy=(uv-0.5)*resolution/focal;
    vec3 delta=rightDir*xy.x+upDir*xy.y;
    vec3 origin=orthographic?eye+delta:eye;
    vec3 ray=orthographic?forwardDir:normalize(forwardDir+delta);
    float stop=z/max(0.001,dot(ray,forwardDir));
    vec3 volume=vec3(0.0);
    for(int i=0;i<lightCount;i++) {
        int slot=32+4*i;
        if(f[slot+3].z>0.0) volume+=f[slot+2].rgb*shaft(origin,ray,stop,slot);
    }
    return sqrt(mix(color*color,vec3(1.0),volume/(0.81+volume)));
}
