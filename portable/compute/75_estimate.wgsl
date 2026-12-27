// Only a traced pixel may be used by a neighbor. The 4x4 mask table
// comes from the same integer sampling pattern as the CPU implementation.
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
fn neighbor(p:vec2u,weight:f32,z:f32) -> vec4f {
    let q=film[p.y*screen().x+p.x];
    let confidence=select(1.,.68,abs(q.w-z)>.05*max(.001,z));
    return vec4f(q.xyz,1.)*(confidence*weight);
}
fn firstEstimate(p:vec2u,z:f32) -> vec4f {
    let cell=cellAt(p);
    let center=anchor(cell);
    let left=anchor(select(cell,max(cell,vec2u(1))-1u,p<center));
    let right=anchor(select(min(cell+1u,vec2u(f[10].zw)-1u),cell,p<center));
    let uv=vec2f(clamp(p,left,right)-left)/vec2f(max(right-left,vec2u(1)));
    return neighbor(left,(1.-uv.x)*(1.-uv.y),z)
        +neighbor(vec2u(right.x,left.y),uv.x*(1.-uv.y),z)
        +neighbor(vec2u(left.x,right.y),(1.-uv.x)*uv.y,z)
        +neighbor(right,uv.x*uv.y,z);
}

@compute @workgroup_size(8,8)
fn estimate(@builtin(global_invocation_id) id:vec3u) {
    let p=id.xy;
    if (any(p>=screen()) || measured(p)) { return; }
    let index=p.y*screen().x+p.x;
    let seed=film[index];
    var c=vec4f(0);
    if (f[9].z==0.) {
        c=firstEstimate(p,seed.w);
    } else {
        // The previous estimate contributes only if few real hits exist.
        let lower=max(p,vec2u(1))-1u;
        let upper=min(p+1u,screen()-1u);
        for (var y=lower.y;y<=upper.y;y++) {
            for (var x=lower.x;x<=upper.x;x++) {
                let coord=vec2u(x,y);
                if (measured(coord)) {
                    c+=neighbor(coord,select(.5,1.,any(coord==p)),seed.w);
                }
            }
        }
        c+=vec4f(seed.xyz,1.)*max(0.,1.75-c.w);
    }
    var result=vec4f(c.xyz/c.w,seed.w);
    if (f[176].w!=0.) { result=reproject(p,result,.82); }
    film[index]=result;
}
