/** Desktop only. Images are in output coordinates for resolved and in active
 * input coordinates for every guide. Reducing the rectangle preserves history. */
@group(1) @binding(0) var hdrInput:texture_storage_2d<rgba16float,write>;
@group(1) @binding(1) var depthInput:texture_storage_2d<r32float,write>;
@group(1) @binding(2) var motionInput:texture_storage_2d<rg32float,write>;
@group(1) @binding(3) var resolved:texture_2d<f32>;
@group(1) @binding(4) var diffuseInput:texture_storage_2d<rgba16float,write>;
@group(1) @binding(5) var specularInput:texture_storage_2d<rgba16float,write>;
@group(1) @binding(6) var normalInput:texture_storage_2d<rgba16float,write>;
@group(1) @binding(7) var distanceInput:texture_storage_2d<r32float,write>;
@group(1) @binding(8) var biasInput:texture_storage_2d<r32float,write>;
@group(1) @binding(9) var displayDepth:texture_2d<f32>;
@group(1) @binding(10) var<storage,read_write> invalidSamples:atomic<u32>;

/** Motion points from a current sample to its unjittered previous projection.
 * Sky vectors have rotation but no parallax. Object displacement is old minus new. */
fn liveMotion(uv:vec2f,z:f32,offset:vec3f) -> vec2f {
    if (f[176].w==0. || f[187].w>0.) { return vec2f(0); }
    let dims=vec2f(screen());
    let xy=pixel(uv*dims);
    let plane=xy.x*f[2].xyz+xy.y*f[3].xyz;
    let eye=f[0].xyz-f[176].xyz+offset;
    var delta=f[1].xyz+plane+eye/max(.04,z);
    var zoom=dot(delta,f[177].xyz);
    if (f[0].w!=0.) {
        if (z>=1e8) { return vec2f(0); }
        delta=plane+eye+z*f[1].xyz;
        zoom=1.;
    }
    if (zoom<.001) { return vec2f(0); }
    let previous=vec2f(dot(delta,f[178].xyz),-dot(delta,f[179].xyz));
    let projected=previous*(f[177].w*dims.x/zoom)/dims+vec2f(.5);
    return clamp((projected-uv)*f[186].xy,-f[186].xy,f[186].xy);
}

fn liveSample(id:vec2u) -> PrimaryGuide {
    let uv=(vec2f(id)+.5+f[186].zw)/f[186].xy;
    let coord=uv*vec2f(screen());
    var loss=vec4f(0);
    var movement=vec3f(0);
    var directOnly=false;
    var guide:PrimaryGuide;
    let c=evaluate(coord,u32(f[187].z),&loss,&movement,&directOnly,true,&guide);
    let depth=f[187].x*c.w+f[187].y;
    let hardware=saturate(select(depth/max(.04,c.w),depth,f[0].w>0.));
    let speed=liveMotion(uv,c.w,movement);
    let p=vec2i(id);
    textureStore(hdrInput,p,vec4f(c.xyz,1));
    textureStore(depthInput,p,vec4f(hardware,0,0,0));
    textureStore(motionInput,p,vec4f(speed,0,0));
    textureStore(biasInput,p,vec4f(guide.particle,0,0,0));
    return guide;
}

@compute @workgroup_size(8,8)
fn traceSR(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(f[186].xy))) { return; }
    _=liveSample(id.xy);
}

@compute @workgroup_size(8,8)
fn traceRR(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(f[186].xy))) { return; }
    let g=liveSample(id.xy);
    let p=vec2i(id.xy);
    textureStore(diffuseInput,p,vec4f(g.diffuse,1));
    textureStore(specularInput,p,vec4f(g.specular,1));
    textureStore(normalInput,p,vec4f(g.normal,g.roughness));
    textureStore(distanceInput,p,vec4f(g.distance,0,0,0));
}

/** Bring only the display-referred scene back to the ordinary grade and lens
 * passes. Film.w stores inverse depth, with a one-unit offset on orthographic views. */
@compute @workgroup_size(8,8)
fn commitLive(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=screen())) { return; }
    let hdr=textureLoad(resolved,vec2i(id.xy),0).rgb;
    if (!all(abs(hdr)<=vec3f(65504))) { atomicOr(&invalidSamples,1u); }
    let uv=(vec2f(id.xy)+.5)/vec2f(screen());
    let pos=clamp(vec2i(uv*f[186].xy-f[186].zw),vec2i(0),vec2i(f[186].xy)-1);
    let d=textureLoad(displayDepth,pos,0).x;
    var inv=(d-f[187].x)/f[187].y;
    if (f[0].w>0.) { inv=1./(1.+(d-f[187].y)/f[187].x); }
    if (d>=1.) { inv=0.; }
    film[id.y*screen().x+id.x]=vec4f(tone(hdr),max(0.,inv));
}
