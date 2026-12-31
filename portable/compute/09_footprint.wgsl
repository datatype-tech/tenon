/** An ellipse in texture space is determined by the ray cone, projected
 * triangle edges and the transformed UV gradients. Keep all taps in the
 * existing atlas binding, including reflected rays and orthographic views. */
struct FilterPath {
    span: f32,
    delta: vec2f,
    count: u32,
}

fn footprintMetric(ab:vec3f,ac:vec3f,dir:vec3f,cone:f32,area:f32) -> vec3f {
    let e=ab-dir*dot(dir,ab);
    let h=ac-dir*dot(dir,ac);
    return vec3f(dot(h,h),-dot(e,h),dot(e,e))*sqr(cone/area);
}

fn footprintPath(limit:f32,span:f32,metric:vec3f,a:vec2f,b:vec2f,size:vec2f) -> FilterPath {
    let one=FilterPath(span,vec2f(0),1u);
    let u=a*size;
    let v=b*size;
    let diagonal=metric.x*u*u+2.*metric.y*u*v+metric.z*v*v;
    let xy=metric.x*u.x*u.y+metric.y*(u.x*v.y+u.y*v.x)+metric.z*v.x*v.y;
    let d=diagonal.x-diagonal.y;
    let major2=.5*(diagonal.x+diagonal.y+sqrt(d*d+4.*xy*xy));
    let area=span*span;
    if (!(major2>1.5625 && major2>1.25*area && major2<1e35)) { return one; }
    let major=sqrt(major2);
    let minor=max(1.,area/major);
    let n=ceil(min(limit,major/minor));
    let axis=select(vec2f(xy,major2-diagonal.x),vec2f(major2-diagonal.y,xy),d>=0.);
    let len=length(axis);
    if (n<2. || !(len>1e-8)) { return one; }
    return FilterPath(max(minor,major/n),axis*(major/(n*len))/size,u32(n));
}

fn texturePath(id:u32,slot:u32,flags:u32,dims:vec2u,du:vec4f,dv:vec4f,metric:vec3f,span:f32) -> FilterPath {
    let second=(flags&256u)!=0u;
    var a=select(du.xy,du.zw,second);
    var b=select(dv.xy,dv.zw,second);
    if ((flags&128u)!=0u) {
        let k=2u+slot*3u;
        let r=row(id,k+1u).zw;
        let scale=row(id,k+2u).zw;
        let rotation=mat2x2f(r,vec2f(-r.y,r.x));
        a=rotation*(a*scale);
        b=rotation*(b*scale);
    }
    return footprintPath(f[12].y,span,metric,a,b,vec2f(dims));
}
