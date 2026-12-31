/** Linear sampling of the traced framebuffer. All lens and display operations
 * finish before any text or touch controls are drawn. */
fn filmAt(p:vec2i) -> vec4f {
    let s=screen();
    let xy=vec2u(clamp(p,vec2i(0),vec2i(s)-1));
    let index=xy.y*s.x+xy.x;
    let raw=film[index];
    if (prefiltered()) { return vec4f(unpack4x8unorm(filtered[index]).xyz,raw.w); }
    return raw;
}
fn bilinear(p:vec2f) -> vec4f {
    let i=vec2i(floor(p));
    let t=fract(p);
    return mix(mix(filmAt(i),filmAt(i+vec2i(1,0)),t.x),mix(filmAt(i+vec2i(0,1)),filmAt(i+1),t.x),t.y);
}
fn luma(c:vec3f) -> f32 { return dot(c,vec3f(0.2126,0.7152,0.0722)); }
fn smoothEdge(p:vec2f,c:vec3f) -> vec3f {
    let i=vec2i(round(p));
    let left=luma(filmAt(i-vec2i(1,0)).xyz);
    let right=luma(filmAt(i+vec2i(1,0)).xyz);
    let up=luma(filmAt(i-vec2i(0,1)).xyz);
    let down=luma(filmAt(i+vec2i(0,1)).xyz);
    let a=luma(c);
    let hi=max(a,max(max(left,right),max(up,down)));
    let lo=min(a,min(min(left,right),min(up,down)));
    if (hi-lo<max(0.035,hi*0.125)) { return c; }
    let d=vec2f(down-up,left-right);
    let step=d*min(3.,1./(min(abs(d.x),abs(d.y))+max(0.008,(left+right+up+down)/32.)));
    let narrow=(bilinear(p-step/6.).xyz+bilinear(p+step/6.).xyz)*0.5;
    let wide=narrow*0.5+(bilinear(p-step*0.5).xyz+bilinear(p+step*0.5).xyz)*0.25;
    let y=luma(wide);
    return select(wide,narrow,y<lo || y>hi);
}
fn defocus(p:vec2f,c:vec3f,z:f32) -> vec3f {
    let aperture=f[14].x*f[10].x/f[2].w;
    let coc=(z-f[14].y)*aperture;
    let radius=min(abs(coc),min(14.0,0.022*f[10].y));
    if (radius<=0.65) { return c; }
    var sum=c*c;
    var amount=1.;
    var dir=vec2f(1,0);
    /** Match the CPU lens disk and omit taps outside the image. */
    for (var i=0;i<20;i++) {
        let r=sqrt((f32(i)+0.5)/20.)*radius;
        let at=vec2u(vec2i(floor(p+dir*r+.5)));
        dir=mat2x2f(-0.73736888,0.67549029,-0.67549029,-0.73736888)*dir;
        if (any(at>=screen())) { continue; }
        let q=filmAt(vec2i(at));
        let other=(q.w-f[14].y)*aperture;
        let reach=select(abs(other),radius,coc>0. && other<coc);
        let w=saturate(reach-r+0.65);
        sum+=q.xyz*q.xyz*w;
        amount+=w;
    }
    return mix(c,sqrt(sum/amount),saturate(2.*(radius-0.65)));
}
fn filmic(c:vec3f) -> vec3f {
    let y=luma(c);
    let gain=(1.92*y+0.10)/(y*(1.92*y+1.10)+0.175);
    let value=y*gain;
    let room=max(0.0,1.0-value);
    let delta=top(c)*gain-value;
    var chroma=1.0;
    if (delta>0.55*room) {
        let excess=delta-0.55*room;
        let span=0.45*room;
        chroma=(0.55*room+span*excess/(span+excess))/delta;
    }
    let mapped=max(vec3f(0),mix(vec3f(value),c*gain,chroma));
    return select(12.92*mapped,1.055*pow(mapped,vec3f(1.0/2.4))-0.055,mapped>=vec3f(0.0031308));
}
fn curveAt(base:vec3f,ndc:vec2f) -> vec3f {
    let curve=f[160];
    let tint=f[161];
    var c=base;
    c*=vec3f(tint.x,1.,tint.y);
    let y=luma(c);
    let vignette=1.0-curve.w*smoothstep(0.085,1.68,dot(ndc,ndc));
    let gain=curve.x*vignette*pow(clamp(y/0.18,0.001,1000.0),curve.y);
    c=max(vec3f(0),mix(vec3f(y),c,curve.z))*gain;
    return c;
}
fn grade(p:vec2f,ndc:vec2f,color:vec3f) -> vec3f {
    let tint=f[161];
    var v=color;
    if (tint.z>0.) {
        var sum=vec3f(0);
        var dir=vec2f(1,0);
        for (var i=0;i<12;i++) {
            let r=sqrt((f32(i)+0.5)/12.)*(3.+f[10].y*0.019);
            let c=filmAt(vec2i(round(p+dir*r))).xyz;
            sum+=smoothstep(0.78,1.,top(c))*c*c;
            dir=mat2x2f(-0.737369,-0.67549,0.67549,-0.737369)*dir;
        }
        v+=(1.-v)*sum*(tint.z*0.43/12.);
    }
    let s=saturate(v*v);
    var c=select(s/(1.1-s),0.81*s/max(1.0-s,vec3f(1.0/255.0)),tint.w>1.5);
    c=curveAt(c,ndc);
    if (tint.w>1.5) { return filmic(c); }
    return sqrt(1.1*c/(1.+c));
}

fn look(c:vec3f,p:vec2f,style:u32,amount:f32) -> vec3f {
    let l=luma(c);
    var result=c;
    switch style {
        case 2u: { result=c*(1.-0.87*smoothstep(0.16,1.72,dot(p,p))); }
        case 3u: { result=vec3f(saturate((l-0.48)*1.18+0.5)); }
        case 4u: {
            let tint=mix(vec3f(-0.045,0.02,0.045),vec3f(0.10,0.025,-0.08),smoothstep(0.1,0.88,l));
            result=(c-0.46)*1.08+0.46+tint;
        }
        case 5u: { result=c*vec3f(1.13,1.02,0.85)+vec3f(0.023,0,0); }
        case 6u: { result=c*vec3f(0.81,1.0,1.14)+vec3f(0,0.015,0.033); }
        case 7u: { result=vec3f(l*1.16,l*1.02,l*0.79); }
        default: {}
    }
    return mix(c,result,amount);
}

@compute @workgroup_size(8,8)
fn resolve(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=screen())) { return; }
    let style=select(u32(f[11].y),0u,f[9].y!=0.);
    let gain=f[11].z;
    let ndc=(vec2f(id.xy)+0.5)/f[10].xy*2.-1.;
    var p=vec2f(id.xy);
    var q=filmAt(vec2i(id.xy));
    if (f[11].x==2.) { storeHistory(id.xy,film[id.y*screen().x+id.x]); }
    if (style==1u && gain>0.) {
        let k=1.-0.38*gain*sqr(saturate(1.-dot(ndc,ndc)*0.5));
        p=(ndc*k+1.)*0.5*f[10].xy-0.5;
        q=bilinear(p);
    }
    var c=q.xyz;
    if (shadowGuide() && !prefiltered()) { c=resolveShadow(vec2i(id.xy),q); }
    if (f[11].x==1. || (f[185].y!=0. && f[13].w==1.)) { c=smoothEdge(p,c); }
    if (fx()==2u && f[9].y==0.) {
        if (f[14].x>0.) { c=defocus(p,c,q.w); }
        if (f[161].w>0.) { c=grade(p,ndc,c); }
    }
    c=look(c,ndc,style,gain);
    /** Half-integer debug samples (e.g. a flat albedo of 0.49) must
     * follow the same round-half-up rule as CPU image export. Normalized
     * packing alone can round those ties to even on some Vulkan drivers. */
    if (f[9].y!=0.) { c=floor(saturate(c)*255.+.50001)/255.; }
    let rgb=select(c.zyx,c,f[11].w>0.);
    outputPixels[id.y*u32(f[9].w)+id.x]=pack4x8unorm(vec4f(rgb,1));
}
