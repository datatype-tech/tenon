const taps=array<vec2f,8>(
    vec2f(0.375,0.125),vec2f(0.625,0.875),vec2f(0.125,0.625),vec2f(0.875,0.375),
    vec2f(0.25,0.375),vec2f(0.75,0.625),vec2f(0.625,0.25),vec2f(0.375,0.75)
);

fn shift(size:vec2u) -> vec2u {
    return size*vec2u(u32(f[178].w),u32(f[179].w))/8u;
}

@compute @workgroup_size(8,8)
fn raygen(@builtin(global_invocation_id) id:vec3u) {
    let dims=screen();
    let grid=vec2u(f[10].zw);
    if (any(id.xy>=grid)) { return; }
    let passIndex=u32(f[9].z);
    let first=(id.xy*dims)/grid;
    let end=((id.xy+1u)*dims)/grid;
    let tile=end-first;
    let tracking=u32(f[176].w);
    /** The host packs the current ray slot above the coverage mask. */
    let slot=u32(f[179u+tile.y][tile.x-1u])>>16u;
    let xy=first+vec2u(slot%tile.x,slot/tile.x);
    let n=xy.x+dims.x*xy.y;
    let pos=vec2f(xy);
    let sweep=u32(f[13].w);
    let frame=passIndex/sweep;
    let mode=u32(f[11].x);
    /** Keep fractional edge tiles on the same AA phase as full tiles. */
    if (mode==2u && passIndex%sweep>=tile.x*tile.y) { return; }
    let same=held(xy);
    var directOnly=false;
    let count=select(select(select(1u,2u,mode==3u),4u,mode==4u),0u,same);
    var c=vec4f(0);
    var guide=vec4f(0);
    var motion=vec3f(0);
    for (var i=0u;i<count;i++) {
        let tap=select(i,(frame+tracking)%8u,mode==2u);
        let delta=select(vec2f(0.5),taps[tap],mode>=2u && f[185].y==0.);
        var hidden=vec4f(0);
        var unused:PrimaryGuide;
        let s=evaluate(pos+delta,select(8u,tap,shadowGuide()),&hidden,&motion,&directOnly,false,&unused);
        let reference=s.xyz+hidden.xyz;
        guide+=vec4f(reference*reference,hidden.w)/f32(count);
        c+=vec4f(s.xyz*s.xyz,s.w)/f32(count);
    }
    /** A static silhouette straddles different depths. Integrate *all*
     * subpixel hits in the same light space as SSAA. Depth rejection
     * belongs to motion reprojection, which starts a fresh sweep. */
    if (mode==2u && frame>0u) {
        let old=film[n];
        let a=max(0.125,1./f32(frame+1u));
        c=mix(vec4f(old.xyz*old.xyz,old.w),c,a);
        if (shadowGuide()) {
            let previous=guideAt(n);
            guide=mix(vec4f(previous.xyz*previous.xyz,previous.w),guide,a);
        }
    }
    if (shadowGuide()) {
        guide=vec4f(sqrt(guide.xyz),guide.w);
        saveGuide(n,guide);
    }
    c=vec4f(sqrt(c.xyz),c.w);
    if (same) {
        c=film[n];
    } else if (tracking!=0u && (f[13].w==1. || f[185].y!=0.)) {
        c=reproject(xy,c,.65,motion);
    }
    if (f[185].y!=0. && fx()<2u) {
        let retain=same || (directOnly && all(motion==vec3f(0)) && converged(xy,c));
        outputPixels[xy.y*u32(f[9].w)+xy.x]=select(0u,1u,retain);
    }
    if (passIndex==0u && any(tile>vec2u(1))) {
        for (var y=first.y;y<end.y;y++) {
            for (var x=first.x;x<end.x;x++) {
                /** Only the traced seed is read as color. Each hole carries
                 * that surface's velocity until the estimate pass. */
                let k=x+dims.x*y;
                film[k]=select(c,vec4f(motion,c.w),f[185].x>0. && k!=n);
                if (shadowGuide()) { saveGuide(x+dims.x*y,guide); }
            }
        }
    } else { film[n]=c; }
}
