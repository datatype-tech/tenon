// Mirror of engine/render/cpu/bsdf.bid.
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
