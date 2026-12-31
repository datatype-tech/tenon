/** Mirror of engine/render/cpu/bsdf.bid. */
vec3 bend(vec3 d, vec3 n, vec3 ng, float eta) {
    vec3 r = refract(d,n,eta);
    if (dot(r,r)<1e-6) {
        r = reflect(d,n);
        if (dot(r,ng)>0.0) return r;
    } else if (dot(r,ng)<0.0) return normalize(r);
    r = refract(d,ng,eta);
    return dot(r,r)<1e-6 ? reflect(d,ng) : normalize(r);
}

vec3 specular(vec3 d, vec3 n, float rough, vec3 base, out vec3 weight) {
    float a = max(0.0001,rough*rough);
    vec3 v = -d;
    float nv = max(0.00001,dot(n,v));
    vec3 stretched = normalize(a*v+(1.0-a)*nv*n);
    vec3 axis = cross(n,stretched);
    vec3 x = dot(axis,axis)<1e-10 ? localDirection(n,vec2(1,0),0.0) : normalize(axis);
    vec3 y = cross(stretched,x);
    vec2 p = disk();
    float t = 0.5*(1.0+dot(n,stretched));
    p.y = (1.0-t)*sqrt(max(0.0,1.0-p.x*p.x))+t*p.y;
    float z = sqrt(max(0.0,1.0-p.x*p.x-p.y*p.y));
    vec3 h = x*p.x+y*p.y+stretched*z;
    h = normalize(h*a+n*((1.0-a)*max(0.0,dot(n,h))));
    if (rough<0.001) h = n;
    vec3 l = reflect(d,h);
    float nl = max(0.0,dot(n,l)), aa = a*a;
    float gv = sqrt(nv*nv*(1.0-aa)+aa);
    float gl = sqrt(nl*nl*(1.0-aa)+aa);
    float g = nl*(nv+gv)/max(1e-9,nl*gv+nv*gl);
    weight = fresnel(base,dot(v,h))*g;
    return l;
}

/** One reflected direction in automatic preview. Fade smoothly into the
 * filtered environment on rough surfaces without counting that light twice. */
bool liveMirror(Contact h, Material m, inout vec3 dir, vec3 n, vec3 ng, vec3 f,
                inout vec3 throughput, inout vec3 radiance, inout float mirror) {
    float rough=m.emission.w;
    vec3 ray=reflect(dir,n);
    float fade=1.0-smoothstep(0.10,0.345,rough);
    vec3 w=f*(fade*(1.0-0.48*rough)*occlusion(h.material,m.maps[4],h.coordinate,h.footprint));
    if (dot(ray,ng)<=0.0 || max(w.r,max(w.g,w.b))<0.01) return false;
    dir=ray;
    throughput*=w;
    if (s.dome.y>0u) {
        mirror=rough;
        radiance-=throughput*domeSky(ray,rough);
    }
    return true;
}
