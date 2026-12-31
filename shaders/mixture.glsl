/** Power carried by the complete material, weighted by the probability of
 * sampling the ray via either visible GGX normals or diffuse illumination. */
float domeDensity(vec3 d) {
    vec2 uv=domeUV(d);
    uint w=s.dome.y,h=s.dome.z,rows=s.dome.w;
    uint i=min(w-1u,uint(uv.x*float(w))),j=min(h-1u,uint(uv.y*float(h)));
    return domeMass(rows,j)*domeMass(rows+h+j*w,i)*float(w*h)/(2.0*PI*PI*max(sin(PI*uv.y),1e-7));
}

vec3 scatterLobes(vec3 d,vec3 n,vec3 ng,vec3 color,vec3 f0,float metal,float rough,
                  float pick,float chance,out vec3 weight) {
    vec3 l;
    weight=vec3(0);
    float diffusePDF;
    if (pick<chance) {
        vec3 unused;
        l=specular(d,n,rough,f0,unused);
        diffusePDF=max(dot(l,n),0.0)/PI;
        if (s.dome.y>0u) diffusePDF=0.5*(diffusePDF+domeDensity(l));
    } else {
        rng+=stepKey;
        if (s.dome.y>0u) {
            float w;
            l=sampleDome(n,w);
            if (w<=0.0) return l;
            diffusePDF=dot(l,n)/(PI*w);
        } else {
            l=cosineSample(n);
            diffusePDF=dot(l,n)/PI;
        }
    }
    float nl=dot(l,n);
    if (nl<=0.0 || dot(l,ng)<=0.0) return l;
    vec3 v=-d;
    vec3 h=normalize(l+v);
    float nh=clamp(dot(n,h),0.0,1.0);
    float nv=max(dot(n,v),0.0001);
    float a2=rough*rough*rough*rough;
    float b=nh*nh*(a2-1.0)+1.0;
    float dist=a2/(PI*b*b);
    float gv=sqrt(nv*nv*(1.0-a2)+a2);
    float gl=sqrt(nl*nl*(1.0-a2)+a2);
    float specPDF=dist/(2.0*(nv+gv));
    float density=mix(diffusePDF,specPDF,chance);
    vec3 f=fresnel(f0,dot(v,h));
    vec3 kd=(1.0-f)*color*((1.0-metal)/PI);
    float visibility=0.5/max(1e-5,nl*gv+nv*gl);
    weight=(kd+f*(dist*visibility))*nl/max(1e-12,density);
    return l;
}
