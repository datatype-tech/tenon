/** raygen only reads these words. resolve replaces them after all primary
 * workgroups complete. The host only displays the first pitch*height words. */
fn historyIndex(p:vec2u) -> u32 {
    return u32(f[9].w)*screen().y+2u*(p.y*screen().x+p.x);
}
fn storeHistory(p:vec2u,c:vec4f) {
    let i=historyIndex(p);
    /** The display prefix is scratch between raygen and this invocation.
     * Alpha in the *private history*, unused by reprojection, records a
     * stable direct sample. The actual presented color stays opaque. */
    let valid=f[185].y!=0. && fx()<2u && outputPixels[p.y*u32(f[9].w)+p.x]==1u;
    outputPixels[i]=pack4x8unorm(vec4f(c.xyz,select(0.,1.,valid)));
    outputPixels[i+1u]=bitcast<u32>(c.w);
}

/** If a measured sample already rounded to the same history and depth,
 * identical direct illumination will repeat the same blend indefinitely. */
fn converged(p:vec2u,c:vec4f) -> bool {
    let i=historyIndex(p);
    return (outputPixels[i]&0xffffffu)==pack4x8unorm(vec4f(c.xyz,0.)) &&
        outputPixels[i+1u]==bitcast<u32>(c.w);
}

fn crosses(origin:vec3f,dir:vec3f) -> bool {
    let t=f[186].xyz-origin;
    let radius=f[187].xyz;
    if (any((abs(t)>radius) & (t*dir<vec3f(0)))) { return false; }
    let a=abs(dir);
    return all(abs(cross(t,dir))<=a.yzx*radius.zxy+a.zxy*radius.yzx);
}

fn held(p:vec2u) -> bool {
    if (f[185].y==0. || f[186].w==0.) { return false; }
    let i=historyIndex(p);
    if ((outputPixels[i]>>24u)==0u) { return false; }
    let r=camera(vec2f(p)+.5);
    if (crosses(r.org,r.dir)) { return false; }
    let distance=1./(bitcast<f32>(outputPixels[i+1u])*dot(r.dir,f[1].xyz));
    let origin=r.org+r.dir*distance;
    for (var j=0u;j<u32(f[8].z);j++) {
        let slot=32u+j*4u;
        let lamp=f[slot];
        if (lamp.w>0. && fx()==0u) { continue; }
        let dir=select(-f[slot+1u].xyz,lamp.xyz-origin,lamp.w>0.);
        if (crosses(origin,dir)) { return false; }
    }
    return true;
}

/** Vertex addresses here already reflect the device's geometry page slots. */
fn displacement(id:u32,base:u32) -> vec3f {
    let group=id/32u;
    let offset=u32(f[base+group/4u][group%4u]);
    if (offset==0u) { return vec3f(0); }
    return f[base+offset+id%32u].xyz;
}
fn movedSurface(hit:Hit) -> vec3f {
    let base=u32(f[185].x);
    let a=displacement(faces[3u*hit.id],base);
    let b=displacement(faces[3u*hit.id+1u],base);
    let c=displacement(faces[3u*hit.id+2u],base);
    return a+((b-a)*hit.uv.x+(c-a)*hit.uv.y);
}

/** Project an unjittered camera ray into the last frame. Using inverse
 * depth also handles the sky (no parallax). Reject disoccluded surfaces,
 * off-screen history and large color changes such as a moving highlight. */
fn reproject(p:vec2u,c:vec4f,weight:f32,motion:vec3f) -> vec4f {
    var trustScale=weight;
    if (f[185].y!=0.) {
        if (all(motion==vec3f(0))) {
            let i=historyIndex(p);
            let depth=bitcast<f32>(outputPixels[i+1u]);
            if (abs(depth-c.w)>.018*max(.001,c.w)) { return c; }
            let old=unpack4x8unorm(outputPixels[i]).xyz;
            let confidence=select(.25,.52,weight<.7)*saturate((.18-top(abs(old-c.xyz)))/.14);
            return vec4f(mix(c.xyz,old,confidence),c.w);
        }
        trustScale=.45;
    }
    let dims=vec2f(screen());
    let xy=pixel(vec2f(p)+.5);
    let dir=f[1].xyz+xy.x*f[2].xyz+xy.y*f[3].xyz;
    let delta=dir+(f[0].xyz-f[176].xyz+motion)*c.w;
    let z=dot(delta,f[177].xyz);
    if (z<=.001) { return c; }
    let q=vec2f(dot(delta,f[178].xyz),-dot(delta,f[179].xyz));
    let spot=q*(f[177].w*dims.x/z)+dims*.5-.5;
    if (any(spot<vec2f(0)) || any(spot>dims-1.)) { return c; }
    let uv=fract(spot);
    let expected=c.w/z;
    let tolerance=.018*max(.001,expected);
    var sum=vec3f(0);
    var mass=0.;
    for (var j=0u;j<4u;j++) {
        let d=vec2u(j%2u,j/2u);
        let tap=vec2u(spot)+d;
        if (any(tap>=screen())) { continue; }
        let i=historyIndex(tap);
        let depth=bitcast<f32>(outputPixels[i+1u]);
        if (abs(depth-expected)>tolerance) { continue; }
        let w=select(1.-uv,uv,d!=vec2u(0));
        sum+=unpack4x8unorm(outputPixels[i]).xyz*w.x*w.y;
        mass+=w.x*w.y;
    }
    if (mass<.45) { return c; }
    let old=sum/mass;
    let trust=trustScale*mass*saturate((.36-top(abs(old-c.xyz)))/.28);
    return vec4f(mix(c.xyz,old,trust),c.w);
}
