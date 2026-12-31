/** Only a traced pixel may be used by a neighbor. The 4x4 mask table
 * comes from the same integer sampling pattern as the CPU implementation. */
fn cellAt(p:vec2u) -> vec2u {
    return ((p+1u)*vec2u(f[10].zw)-1u)/screen();
}
fn measured(p:vec2u) -> bool {
    let grid=vec2u(f[10].zw);
    let cell=cellAt(p);
    let start=cell*screen()/grid;
    let span=(cell+1u)*screen()/grid-start;
    let bits=u32(f[179u+span.y][span.x-1u]);
    let local=p-start;
    return (bits & (1u<<(local.x+local.y*span.x)))!=0u;
}
fn anchor(cell:vec2u) -> vec2u {
    let extent=screen();
    let count=vec2u(f[10].zw);
    let a=cell*extent/count;
    return a+shift((cell+1u)*extent/count-a);
}
fn neighbor(p:vec2u,weight:f32,z:f32,guide:ptr<function,vec4f>) -> vec4f {
    let q=film[p.y*screen().x+p.x];
    let confidence=select(1.,.68,abs(q.w-z)>.05*max(.001,z));
    if (shadowGuide()) { *guide+=guideAt(p.y*screen().x+p.x)*(confidence*weight); }
    return vec4f(q.xyz,1.)*(confidence*weight);
}
fn firstEstimate(p:vec2u,z:f32,guide:ptr<function,vec4f>) -> vec4f {
    let cell=cellAt(p);
    let center=anchor(cell);
    let left=anchor(select(cell,max(cell,vec2u(1))-1u,p<center));
    let right=anchor(select(min(cell+1u,vec2u(f[10].zw)-1u),cell,p<center));
    let uv=vec2f(clamp(p,left,right)-left)/vec2f(max(right-left,vec2u(1)));
    return neighbor(left,(1.-uv.x)*(1.-uv.y),z,guide)
        +neighbor(vec2u(right.x,left.y),uv.x*(1.-uv.y),z,guide)
        +neighbor(vec2u(left.x,right.y),(1.-uv.x)*uv.y,z,guide)
        +neighbor(right,uv.x*uv.y,z,guide);
}

/** At 2/16 coverage, adjacent samples form a square grid with basis
 * vectors (2,2) and (2,-2). Bilinear weights in that basis keep each
 * measured highlight from turning into a disconnected point. */
fn diagonalEstimate(p:vec2u,z:f32,guide:ptr<function,vec4f>) -> vec4f {
    let u=(p.x+p.y+2u)&3u;
    let v=(p.x-p.y)&3u;
    let base=vec2i(p)-vec2i(i32(u+v),i32(u)-i32(v))/2;
    var c=vec4f(0);
    for (var i=0;i<4;i++) {
        let a=i&1;
        let b=i>>1u;
        let pos=vec2u(base+2*vec2i(a+b,a-b));
        if (all(pos<screen())) {
            let weight=select(4u-u,u,a!=0)*select(4u-v,v,b!=0);
            c+=neighbor(pos,f32(weight),z,guide);
        }
    }
    return c;
}

@compute @workgroup_size(8,8)
fn estimate(@builtin(global_invocation_id) id:vec3u) {
    let p=id.xy;
    if (any(p>=screen()) || measured(p)) { return; }
    let index=p.y*screen().x+p.x;
    let seed=film[index];
    var guide=vec4f(0);
    var c=vec4f(0);
    if (f[9].z==0.) {
        c=firstEstimate(p,seed.w,&guide);
    } else if (f[9].z==1. && all(screen()==4u*vec2u(f[10].zw))) {
        c=diagonalEstimate(p,seed.w,&guide);
    } else {
        let wide=(f[9].z==1. && f[13].w>4.) || (f[9].z==2. && f[13].w>9.);
        let radius=select(1u,2u,wide);
        let lower=max(p,vec2u(radius))-radius;
        let upper=min(p+radius,screen()-1u);
        for (var y=lower.y;y<=upper.y;y++) {
            for (var x=lower.x;x<=upper.x;x++) {
                let coord=vec2u(x,y);
                let d=vec2i(coord)-vec2i(p);
                let weight=select(select(1,2,any(coord==p)),
                    (3-abs(d.x+d.y))*(3-abs(d.x-d.y)),wide);
                if (weight>0 && measured(coord)) {
                    c+=neighbor(coord,f32(weight),seed.w,&guide);
                }
            }
        }
    }
    if (c.w==0.) { return; }
    var result=vec4f(c.xyz/c.w,seed.w);
    if (f[176].w!=0.) { result=reproject(p,result,.82,select(vec3f(0),seed.xyz,f[185].x>0.)); }
    if (shadowGuide()) { saveGuide(index,guide/c.w); }
    film[index]=result;
}
