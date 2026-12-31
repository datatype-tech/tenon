struct MapCone {
    vec2 span;
    vec4 du, dv;
    vec3 metric;
};

struct FilterPath {
    float width;
    vec2 delta;
    int count;
};

MapCone projectedCone(vec3 ab,vec3 ac,vec3 dir,vec4 du,vec4 dv,float width) {
    float area=max(abs(dot(cross(ab,ac),dir)),1e-16);
    vec2 dets=du.xz*dv.yw-du.yw*dv.xz;
    vec3 metric=vec3(0);
    if (((s.options>>8)&255u)>1u) {
        vec3 e=ab-dir*dot(ab,dir), f=ac-dir*dot(ac,dir);
        float k=width/area;
        metric=vec3(dot(f,f),-dot(e,f),dot(e,e))*(k*k);
    }
    return MapCone(width*sqrt(abs(dets)/area),du,dv,metric);
}

/** Diagonalize the transformed texture footprint, then cover its major
 * axis with trilinear samples. The minor axis sets the mip level. */
FilterPath texturePath(int index,int slot,uvec4 image,MapCone cone) {
    bool second=(image.w&MAP_UV1)!=0u;
    vec2 dims=vec2(image.yz);
    float area=dims.x*dims.y;
    vec2 a=second?cone.du.zw:cone.du.xy;
    vec2 b=second?cone.dv.zw:cone.dv.xy;
    if ((image.w&MAP_TRANSFORM)!=0u) {
        Mapping op=s.mapping[index][slot];
        a=uvVector(op,a);
        b=uvVector(op,b);
        area*=abs(op.uv.z*op.uv.w);
    }
    float span=(second?cone.span.y:cone.span.x)*sqrt(area);
    FilterPath one=FilterPath(span,vec2(0),1);
    uint limit=(s.options>>8)&255u;
    if (limit<=1u) return one;
    a*=dims;
    b*=dims;
    vec3 metric=cone.metric;
    vec2 diagonal=metric.x*a*a+2.*metric.y*a*b+metric.z*b*b;
    float xy=metric.x*a.x*a.y+metric.y*(a.x*b.y+a.y*b.x)+metric.z*b.x*b.y;
    float d=diagonal.x-diagonal.y;
    float major2=.5*(diagonal.x+diagonal.y+sqrt(d*d+4.*xy*xy));
    if (!(major2>1.5625 && major2>1.25*span*span && major2<1e35)) return one;
    float major=sqrt(major2);
    float minor=max(1.,span*span/major);
    float n=ceil(min(float(limit),major/minor));
    vec2 axis=d>=0.?vec2(major2-diagonal.y,xy):vec2(xy,major2-diagonal.x);
    float len=length(axis);
    if (n<2. || !(len>1e-8)) return one;
    return FilterPath(max(minor,major/n),axis*(major/(n*len))/dims,int(n));
}
