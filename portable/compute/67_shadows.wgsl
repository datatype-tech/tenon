/** The tail of the output buffer follows optional two-word TAA history.
 * Raygen owns the measured locations, estimate fills the remaining pixels,
 * and resolve only reads. No display filtering feeds back into the film. */
fn shadowGuide() -> bool { return (u32(f[12].w)&64u)!=0u; }
fn shadowIndex(index:u32) -> u32 {
    return (u32(f[9].w)+select(0u,2u*screen().x,f[11].x==2.))*screen().y+index;
}
/** Accumulate the unoccluded reference with the same radiance weights
 * as the film. Alpha marks the glossy lobe width. A zero word is invalid. */
fn guideAt(index:u32) -> vec4f {
    let v=unpack4x8unorm(outputPixels[shadowIndex(index)]);
    return vec4f(v.xyz,v.w*(255./128.));
}
fn saveGuide(index:u32,guide:vec4f) {
    let value=vec4f(guide.xyz,floor(guide.w*128.+.5)/255.);
    outputPixels[shadowIndex(index)]=select(0u,pack4x8unorm(value),guide.w>=.99999);
}

const shadowOffsets=array<vec2i,24>(
    vec2i(-1,0),vec2i(1,0),vec2i(0,-1),vec2i(0,1),
    vec2i(-1,-1),vec2i(-1,1),vec2i(1,-1),vec2i(1,1),
    vec2i(-2,0),vec2i(2,0),vec2i(0,-2),vec2i(0,2),
    vec2i(-2,-1),vec2i(-2,1),vec2i(2,-1),vec2i(2,1),
    vec2i(-1,-2),vec2i(-1,2),vec2i(1,-2),vec2i(1,2),
    vec2i(-2,-2),vec2i(2,2),vec2i(-2,2),vec2i(2,-2)
);

fn resolveShadow(p:vec2i,c:vec4f) -> vec3f {
    if (c.w<=0.) { return c.xyz; }
    let w=screen().x;
    let center=guideAt(u32(p.y)*w+u32(p.x));
    if (center.w==0.) { return c.xyz; }
    let reference=center.xyz;
    let kernel=f[184];
    let gloss=center.w>1.004;
    var mass=select(kernel.z,1.25,gloss);
    var sum=(reference-c.xyz)*mass;
    for (var k=0;k<select(i32(kernel.y),24,gloss);k++) {
        let q=vec2u(p+i32(kernel.x)*shadowOffsets[k]);
        if (any(q>=screen())) { continue; }
        let i=q.y*w+q.x;
        let other=film[i];
        let spatial=saturate(1.-abs(c.w-other.w)/(.026*c.w));
        if (spatial<=0.) { continue; }
        let guide=guideAt(i);
        if (guide.w!=center.w) { continue; }
        let delta=reference-guide.xyz;
        let confidence=saturate(1.-dot(delta,delta)/sqr(44./255.));
        let outer=select(.425,.75,k<12 || center.w>1.012);
        let weight=select(1.,outer,k>=4)*spatial*confidence;
        sum+=(guide.xyz-other.xyz)*weight;
        mass+=weight;
    }
    return saturate(reference-sum/mass);
}

/** A single packed display sample per pixel keeps the lens gather independent
 * of the cost of shadow filtering. Never feed this plane into the next frame. */
fn prefiltered() -> bool { return f[184].w!=0.; }
@compute @workgroup_size(8,8)
fn denoise(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=screen())) { return; }
    let index=id.y*screen().x+id.x;
    let c=resolveShadow(vec2i(id.xy),film[index]);
    filtered[index]=pack4x8unorm(vec4f(c,1));
}
