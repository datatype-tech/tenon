// raygen only reads these words. resolve replaces them after all primary
// workgroups complete. The host only displays the first pitch*height words.
fn historyIndex(p:vec2u) -> u32 {
    return u32(f[9].w)*screen().y+2u*(p.y*screen().x+p.x);
}
fn storeHistory(p:vec2u,c:vec4f) {
    let i=historyIndex(p);
    outputPixels[i]=pack4x8unorm(vec4f(c.xyz,1));
    outputPixels[i+1u]=bitcast<u32>(c.w);
}

// Project an unjittered camera ray into the last frame. Using inverse
// depth also handles the sky (no parallax). Reject disoccluded surfaces,
// off-screen history and large color changes such as a moving highlight.
fn reproject(p:vec2u,c:vec4f,weight:f32) -> vec4f {
    let dims=vec2f(screen());
    let xy=pixel(vec2f(p)+.5);
    let dir=f[1].xyz+xy.x*f[2].xyz+xy.y*f[3].xyz;
    let delta=dir+(f[0].xyz-f[176].xyz)*c.w;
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
    let trust=weight*mass*saturate((.36-top(abs(old-c.xyz)))/.28);
    return vec4f(mix(c.xyz,old,trust),c.w);
}
