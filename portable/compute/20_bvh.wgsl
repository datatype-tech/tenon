fn interval(n:Node,org:vec3f,inv:vec3f,start:f32,limit:f32) -> f32 {
    let a=(n.lo-org)*inv;
    let b=(n.hi-org)*inv;
    let lo=max(top(min(a,b)),start);
    let hi=min(bottom(max(a,b)),limit);
    return select(-1.0,lo,lo<=hi*1.000002);
}

/** Project the two-dimensional edge tests along the ray's dominant axis.
 * Every shared edge uses the same two endpoints even when facing away. */
fn shear(p:vec3f,ax:vec3u,basis:vec3f) -> vec3f {
    let z=p[ax.z];
    return vec3f(vec2f(p[ax.x],p[ax.y])-basis.xy*z,z*basis.z);
}

/** The CPU builder limits the tree to 40 levels. Siblings are contiguous.
 * Near-first traversal shortens the interval as soon as we see a surface. */
fn trace(r:Ray,shadow:bool,secondary:bool) -> Hit {
    var result=Hit(r.far,vec2f(0),MISS,1.0);
    if (f[9].x==0.0) { return result; }
    let ad=abs(r.dir);
    let inv=select(vec3f(-1.0),vec3f(1.0),r.dir>=vec3f(0.0))/max(ad,vec3f(1e-28));
    let first=select(1u,0u,ad.x>ad.y);
    let z=select(first,2u,ad.z>ad[first]);
    let ax=vec3u((z+1u)%3u,(z+2u)%3u,z);
    let k=vec3f(r.dir[ax.x],r.dir[ax.y],1.0)*inv[z];
    var pending:array<u32,44>;
    var next=1u;
    pending[0]=0u;
    loop {
        if (next==0u) { break; }
        next--;
        let node=nodes[pending[next]];
        if (node.count==0u) {
            let i=node.first;
            let a=interval(nodes[i],r.org,inv,r.near,result.t);
            let b=interval(nodes[i+1u],r.org,inv,r.near,result.t);
            if (a>=0.0 && b>=0.0) {
                pending[next]=i+u32(a<b);
                next++;
                pending[next]=i+u32(a>=b);
                next++;
            } else if (a>=0.0 || b>=0.0) {
                pending[next]=i+u32(b>=0.0);
                next++;
            }
            continue;
        }
        for (var j=0u;j<node.count;j++) {
            let id=traversal.order[node.first+j];
            let a=verts[faces[3u*id]];
            if (secondary && (a.tag>>24u)!=0u) { continue; }
            let b=verts[faces[3u*id+1u]];
            let c=verts[faces[3u*id+2u]];
            let x=shear(a.posNx.xyz-r.org,ax,k);
            let y=shear(b.posNx.xyz-r.org,ax,k);
            let p=shear(c.posNx.xyz-r.org,ax,k);
            let bary=vec3f(det(y.xy,p.xy),det(p.xy,x.xy),det(x.xy,y.xy));
            if (top(bary)>0.0 && bottom(bary)<0.0) { continue; }
            let sum=bary.x+bary.y+bary.z;
            if (sum==0.0) { continue; }
            let t=dot(bary,vec3f(x.z,y.z,p.z))/sum;
            if (t<r.near || t>=result.t) { continue; }
            let bc=bary.yz/sum;
            let alpha=coverage(a,b,c,bc);
            if (alpha<=select(0.0,0.5,secondary && !shadow)) { continue; }
            result=Hit(t,bc,id,alpha);
            if (shadow && (u32(f[12].w)&384u)==0u) { return result; }
        }
    }
    return result;
}

/** Keep the early any-hit path for opaque/cutout-only scenes. Blended
 * and glass layers need depth ordering to skip coplanar triangles at a shared edge. */
fn transmittance(segment:Ray) -> vec3f {
    var ray=segment;
    var value=vec3f(1);
    var entry=0.;
    for (var layer=0u;layer<16u;layer++) {
        let hit=trace(ray,true,true);
        if (hit.id==MISS) { break; }
        var through=vec3f(0);
        if ((u32(f[12].w)&256u)!=0u) {
            let a=verts[faces[hit.id*3u]];
            let optics=row(a.material,18u);
            if (optics.x>0.) {
                let b=verts[faces[hit.id*3u+1u]];
                let c=verts[faces[hit.id*3u+2u]];
                let g=cross(b.posNx.xyz-a.posNx.xyz,c.posNx.xyz-a.posNx.xyz);
                var paint=row(a.material,0u);
                let sigma=row(a.material,19u).xyz;
                if (dot(g,ray.dir)<=0.) {
                    if (top(sigma)>0.) { entry=hit.t; }
                    if (optics.w>0. || row(a.material,17u).z>0.) {
                        let h=unpackSurface(ray,hit);
                        paint=vec4f(h.base,h.metal);
                    }
                    through=saturate(paint.xyz);
                } else {
                    through=exp(-sigma*(hit.t-entry));
                }
                through*=(1.-paint.w)*optics.x*(1.-optics.z);
            }
        }
        value*=mix(vec3f(1),through,hit.alpha);
        if (top(value)<.001) { return vec3f(0); }
        ray.near=hit.t+max(.00001,hit.t*.000002);
    }
    return value;
}
