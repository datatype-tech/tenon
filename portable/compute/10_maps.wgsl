struct Map {
    dims: vec2u,
    start: u32,
    flags: u32,
    st: vec2f,
    strength: f32,
    texels: f32,
}
fn materialMap(mat:u32,slot:u32,coord:vec4f) -> Map {
    let k=2u+slot*3u;
    let data=vec4u(row(mat,k));
    let prop=row(mat,k+1u);
    let flags=u32(prop.x);
    var st=select(coord.xy,coord.zw,(flags & 256u)!=0u);
    var area=f32(data.z)*f32(data.w);
    if ((flags & 128u)!=0u) {
        let t=row(mat,k+2u);
        area*=abs(t.z*t.w);
        st=t.xy+mat2x2f(prop.z,prop.w,-prop.w,prop.z)*(t.zw*st);
    }
    return Map(data.zw,data.x+8192u*data.y,flags,st,prop.y,sqrt(area));
}
fn wrap(x:f32,mode:u32) -> f32 {
    if ((mode & 3u)==1u) { return saturate(x); }
    if ((mode & 3u)==2u) { return 1.0-abs(2.0*fract(0.5*x)-1.0); }
    return fract(x);
}
fn edge(x:i32,size:u32,mode:u32) -> u32 {
    let n=i32(size);
    if ((mode & 3u)!=0u) { return u32(clamp(x,0,n-1)); }
    return u32(select(select(x,0,x>=n),n-1,x<0));
}
fn tiledMap(m:Map) -> bool {
    return (m.flags & 512u)!=0u && max(m.dims.x,m.dims.y)>64u;
}
fn header(m:Map) -> u32 {
    return (m.flags>>10u)&1u;
}
fn mapAddress(m:Map,x:u32,y:u32) -> u32 {
    if (!tiledMap(m)) { return m.start+x+m.dims.x*y; }
    let page=atlas[m.start+header(m)+x/64u+((m.dims.x+63u)/64u)*(y/64u)];
    let scale=1u<<(page>>28u);
    let u=x/scale;
    let v=y/scale;
    let pitch=min(64u,(m.dims.x+scale-1u)/scale-u/64u*64u);
    return (page & 0x0fffffffu)+u%64u+pitch*(v%64u);
}
fn texel(m:Map,p:vec2i,srgb:bool) -> vec4f {
    let idx=mapAddress(m,edge(p.x,m.dims.x,m.flags),edge(p.y,m.dims.y,m.flags>>2u));
    let c=unpack4x8unorm(atlas[idx]);
    if (!srgb) { return c; }
    let v=select(pow((c.xyz+0.055)/1.055,vec3f(2.4)),c.xyz/12.92,c.xyz<=vec3f(0.04045));
    return vec4f(v,c.w);
}
fn layer(source:Map,srgb:bool,report:bool) -> vec4f {
    var m=source;
    let st=vec2f(wrap(m.st.x,m.flags),wrap(m.st.y,m.flags>>2u));
    if (tiledMap(m)) {
        let p=vec2i(st*vec2f(m.dims));
        let x=edge(p.x,m.dims.x,m.flags);
        let y=edge(p.y,m.dims.y,m.flags>>2u);
        let k=x/64u+((m.dims.x+63u)/64u)*(y/64u);
        if (report && header(m)!=0u) {
            let id=atlas[m.start]+k;
            atomicOr(&traversal.sampled[id>>5u],1u<<(id&31u));
        }
        let page=atlas[m.start+header(m)+k];
        for (var k=0u;k<(page>>28u);k++) { m=coarser(m); }
    }
    let q=st*vec2f(m.dims);
    if ((m.flags & 16u)!=0u) { return texel(m,vec2i(q),srgb); }
    let i=vec2i(floor(q-0.5));
    let s=fract(q-0.5);
    return mix(mix(texel(m,i,srgb),texel(m,i+vec2i(1,0),srgb),s.x),
               mix(texel(m,i+vec2i(0,1),srgb),texel(m,i+vec2i(1),srgb),s.x),s.y);
}
fn coarser(m:Map) -> Map {
    let cells=select(m.dims,(m.dims+63u)/64u,tiledMap(m));
    return Map((m.dims+1u)/2u,m.start+cells.x*cells.y+select(0u,header(m),tiledMap(m)),
               m.flags,m.st,m.strength,m.texels);
}
/** Ray differentials use the area of a projected pixel footprint. Compute
 * mips in the original UV set so wrapping cannot produce spurious seams. */
fn mapped(m:Map,footprint:vec2f,srgb:bool,id:u32,slot:u32,du:vec4f,dv:vec4f,metric:vec3f) -> vec4f {
    var span=m.texels*select(footprint.x,footprint.y,(m.flags&256u)!=0u);
    var t=m;
    var path=FilterPath(span,vec2f(0),1u);
    if ((m.flags&16u)!=0u) { span=1.; }
    else if (f[12].y>1.) {
        path=texturePath(id,slot,m.flags,m.dims,du,dv,metric,span);
        span=path.span;
    }
    for (var i=0;i<20;i++) {
        if (span<2.0 || all(t.dims==vec2u(1))) { break; }
        t=coarser(t);
        span*=0.5;
    }
    let blend=select(0.,saturate(log2(max(span,1.))),any(t.dims!=vec2u(1)));
    var value=vec4f(0);
    for (var i=0u;i<select(1u,2u,blend>0.);i++) {
        let amount=select(1.-blend,blend,i>0u)/f32(path.count);
        for (var j=0u;j<path.count;j++) {
            t.st=m.st+path.delta*(f32(j)+.5-.5*f32(path.count));
            value+=layer(t,srgb,true)*amount;
        }
        t=coarser(t);
    }
    return value;
}
fn coverage(a:Vertex,b:Vertex,c:Vertex,bary:vec2f) -> f32 {
    if ((u32(f[12].w)&32u)==0u) { return 1.0; }
    let info=row(a.material,17u);
    if (info.x<=0.0 && info.w<0.5) { return 1.0; }
    var alpha=info.y;
    if ((u32(info.z)&1u)!=0u) {
        let coord=uv(a)*(1.0-bary.x-bary.y)+uv(b)*bary.x+uv(c)*bary.y;
        alpha*=layer(materialMap(a.material,0u,coord),false,false).w;
    }
    if (info.w>0.5) { return saturate(alpha); }
    return select(0.0,1.0,alpha>=info.x);
}
fn det(a:vec2f,b:vec2f) -> f32 { return a.x*b.y-a.y*b.x; }
fn unpackCone(r:Ray,h:Hit,cone:f32) -> Surface {
    let a=verts[faces[3u*h.id]];
    let b=verts[faces[3u*h.id+1u]];
    let c=verts[faces[3u*h.id+2u]];
    let id=a.material;
    let ab=b.posNx.xyz-a.posNx.xyz;
    let ac=c.posNx.xyz-a.posNx.xyz;
    let coords=uv(a)*(1.0-h.uv.x-h.uv.y)+uv(b)*h.uv.x+uv(c)*h.uv.y;
    let plane=cross(ab,ac);
    var g=safe(plane);
    var n=safe(normal(a)*(1.0-h.uv.x-h.uv.y)+normal(b)*h.uv.x+normal(c)*h.uv.y);
    if (dot(n,n)<0.5) { n=g; }
    var base=row(id,0u);
    var emission=row(id,1u);
    var ao=1.0;
    let maps=u32(row(id,17u).z);
    if (maps!=0u) {
        let du=uv(b)-uv(a);
        let dv=uv(c)-uv(a);
        let area=max(1e-16,length(plane)*max(0.04,abs(dot(g,r.dir))));
        let span=sqrt(abs(vec2f(det(du.xy,dv.xy),det(du.zw,dv.zw)))/area)*cone;
        var metric=vec3f(0);
        if (f[12].y>1.) { metric=footprintMetric(ab,ac,r.dir,cone,area); }
        for (var i=0u;i<5u;i++) {
            if ((maps&(1u<<i))==0u) { continue; }
            let m=materialMap(id,i,coords);
            let sample=mapped(m,span,i==0u || i==2u,id,i,du,dv,metric);
            switch i {
                case 0u: { base*=vec4f(sample.xyz,1); }
                case 1u: { base.w*=sample.z; emission.w*=sample.y; }
                case 2u: { emission*=vec4f(sample.xyz,1); }
                case 3u: {
                    let orig=materialMap(id,3u,uv(a)).st;
                    let x=materialMap(id,3u,uv(b)).st-orig;
                    let y=materialMap(id,3u,uv(c)).st-orig;
                    let t=det(x,y);
                    let along=(ab*y.y-ac*x.y)*sign(t);
                    let tangent=safe(along-n*dot(n,along));
                    let bitangent=cross(n,tangent)*sign(t*dot(plane,n));
                    let q=sample.xyz*2.0-1.0;
                    let v=safe((tangent*q.x+bitangent*q.y)*m.strength+n*q.z);
                    if (abs(t)>1e-12 && dot(v,n)>0.0) {
                        n=v;
                        /** Filter subpixel normal variance in squared GGX alpha. */
                        let size=m.texels*select(span.x,span.y,(m.flags&256u)!=0u);
                        let lost=.984375-dot(q,q);
                        if (lost>0. && size>1. && (m.flags&16u)==0u && any(m.dims!=vec2u(1))) {
                            let amount=min(.125,.25*lost*m.strength*m.strength)*saturate(size*size-1.);
                            let a=emission.w*emission.w;
                            emission.w=sqrt(sqrt(mix(a*a,1.,amount)));
                        }
                    }
                }
                default: { ao=mix(1.0,sample.r,m.strength); }
            }
        }
    }
    let entering=dot(g,r.dir)<=0.;
    let optics=row(id,18u);
    let medium=row(id,19u);
    let point=a.posNx.xyz+ab*h.uv.x+ac*h.uv.y;
    if (optics.w>0.) {
        let tint=row(id,20u);
        let intensity=grainStrength(u32(optics.w),medium.w,point,n,coords.xyz);
        base=vec4f(mix(base.xyz,tint.xyz,saturate(intensity*tint.w)),base.w);
    }
    if (!entering) { g = -g; }
    if (dot(n,g)<0.0) { n = -n; }
    if (dot(n,r.dir)> -1e-4) { n=g; }
    return Surface(point,n,g,base.xyz,emission.xyz,
                   clamp(emission.w,0.055,1.0),base.w,ao,a.tag>>24u,
                   optics.x,optics.y,optics.z,medium.xyz,entering);
}

fn unpackSurface(r:Ray,h:Hit) -> Surface {
    let cone=select(h.t,1.0,f[0].w>0.5)*f[2].w/(f[1].w*f[10].x);
    return unpackCone(r,h,cone);
}
