struct Continuation {
    ray:Ray,
    weight:vec3f,
    sigma:vec3f,
    rough:f32,
    glass:bool,
}

/** Exactly one new ray per hit. Pick the lobe in proportion to throughput
 * and divide its contribution by the probability of selecting it. */
fn continuation(h:Surface,eye:vec3f,s:Sequence,baked:f32) -> Continuation {
    let n=h.normal;
    let nv=max(.0001,dot(n,eye));
    let spec=fresnel(h,nv);
    let kd=diffuse(h,spec)*(h.ao*(1.-baked));
    let d=top(kd);
    let m=top(spec)*h.ao;
    var g:GlassRay;
    if (h.transmit>0.) { g=glassStep(h,-eye); }
    let t=top(g.weight);
    let sum=d+m+t;
    let pick=randomAxis(s,6u)*sum;
    let zero=vec3f(0);
    if (pick<t) { return Continuation(g.ray,g.weight*(sum/t),g.sigma,0.,true); }
    var dir=vec3f(0);
    var weight=zero;
    var rough=.49;
    if (pick<t+d) {
        dir=orient(n,sampleDisk(s,8u));
        weight=kd*(sum/d);
    } else if (m>0.) {
        let micro=glossyNormal(h,eye,sampleDisk(s,4u).xy);
        dir=reflect(-eye,micro);
        let nl=saturate(dot(dir,n));
        let a2=sqr(sqr(h.rough));
        let gv=sqrt(sqr(nv)*(1.-a2)+a2);
        let gl=sqrt(sqr(nl)*(1.-a2)+a2);
        let mask=nl*(nv+gv)/max(1e-9,nl*gv+nv*gl);
        weight=fresnel(h,dot(eye,micro))*(h.ao*mask*sum/m);
        rough=h.rough*.62;
    }
    if (dot(dir,h.geometric)<=0.) { weight=zero; }
    let inside=h.transmit>0. && !h.entering;
    return Continuation(Ray(offset(h),dir,.00008,1e9),weight,select(zero,h.absorption,inside),rough,false);
}

fn waterInterface(h:Surface,eye:vec3f) -> Surface {
    var v=h;
    let id=u32(f[12].z)+h.water-1u;
    v.normal=ripple(h,eye);
    v.rough=.08;
    v.base=vec3f(1);
    v.metal=0.;
    v.transmit=.98;
    v.ior=1.333;
    v.f0=.02037;
    v.absorption=max(row(id,2u).xyz,vec3f(0));
    return v;
}

struct Measurement {
    radiance:vec3f,
    depth:f32,
    normal:vec3f,
    albedo:vec3f,
    rough:f32,
}

fn photograph(primary:Ray,sequence:Sequence) -> Measurement {
    var ray=primary;
    var start=ray.near;
    var s=sequence;
    var result:Measurement;
    var sum=vec3f(0);
    var weight=vec3f(1);
    var sigma=vec3f(0);
    var cone=0.;
    var rough=0.;
    var scatter=0u;
    var interfaces=0u;
    var skips=0u;
    for (var k=0u;k<32u;k++) {
        let hit=trace(ray,false,false);
        /** Coverage is evaluated per ray. An uncovered layer does not
         * consume a bounce or double-count the distance inside a medium. */
        if (hit.alpha<1. && randomAxis(s,128u+skips)>=hit.alpha && skips<16u) {
            ray.near=hit.t+max(.00001,hit.t*.000002);
            skips++;
            continue;
        }
        if (f[13].x>0.) {
            let medium=photoMedium(Ray(ray.org,ray.dir,start,hit.t),false);
            sum+=weight*medium.xyz;
            weight*=medium.w;
        }
        if (hit.id==MISS) {
            sum+=weight*photoSky(ray.dir,rough);
            break;
        }
        cone=select(cone+hit.t/photoFocal(),1./photoFocal(),f[0].w>.5);
        var h=unpackCone(ray,hit,cone);
        let eye = -ray.dir;
        if (h.water!=0u) { h=waterInterface(h,eye); }
        if (scatter+interfaces==0u) {
            result.depth=hit.t;
            result.normal=h.normal;
            result.albedo=h.base;
            result.rough=h.rough;
            if (h.transmit>0. && !h.entering) { sigma=h.absorption; }
        }
        weight*=exp(-sigma*hit.t);
        /** A baked field replaces its fraction of the diffuse lobe only.
         * Reflections and refractions still travel to the next surface. */
        let field=probeField(h.pos,h.normal);
        let kd=diffuse(h,fresnel(h,dot(h.normal,eye)));
        let irradiance=field.xyz*(h.ao*field.w);
        var term=weight*(photoLight(h,eye,s)+kd*irradiance);
        if (scatter>0u) { term*=min(1.,12./max(1.,top(term))); }
        sum+=term;
        let step=continuation(h,eye,s,field.w);
        if (step.glass) {
            if (interfaces>=8u) { break; }
            interfaces++;
        } else {
            if (scatter>=outputPixels[7]) { break; }
            scatter++;
        }
        weight*=step.weight;
        let amount=top(weight);
        if (!(amount>.0001)) { break; }
        if (scatter>=3u && !step.glass) {
            let p=clamp(amount,.1,.95);
            if (randomAxis(s,11u)>=p) { break; }
            weight/=p;
        }
        s.seed=hash(s.seed+0xb095f3cdu+k);
        ray=step.ray;
        start=ray.near;
        sigma=step.sigma;
        rough=max(rough,step.rough);
    }
    if (f[5].w>0. && result.depth>0.) {
        sum=mix(sum,photoSky(primary.dir,0.),1.-exp(-f[5].w*max(0.,result.depth-f[185].z)));
    }
    result.radiance=clamp(sum,vec3f(0),vec3f(65504));
    return result;
}

@compute @workgroup_size(8,8)
fn expose(@builtin(global_invocation_id) id:vec3u) {
    let size=photoSize();
    let xy=stripPixel(id.xy);
    if (any(xy>=size)) { return; }
    let n=size.x*size.y;
    let index=xy.x+xy.y*size.x;
    let s=Sequence(hash(index+18381u),outputPixels[0]);
    let primary=apertureRay(xy,s);
    let p=photograph(primary,s);
    if (s.index==0u) {
        film[index]=vec4f(p.radiance,0);
        outputPixels[PHOTO_BASE+n+index]=bitcast<u32>(p.depth*dot(primary.dir,f[1].xyz));
        outputPixels[PHOTO_BASE+2u*n+index]=pack4x8snorm(vec4f(p.normal,p.rough));
        outputPixels[PHOTO_BASE+3u*n+index]=pack4x8unorm(vec4f(p.albedo,1));
    } else {
        let previous=film[index];
        let delta=p.radiance-previous.xyz;
        let mean=previous.xyz+delta/f32(s.index+1u);
        let m2=previous.w+luma(delta)*luma(p.radiance-mean);
        film[index]=vec4f(mean,max(0.,m2));
        let variance=max(0.,m2)/(f32(s.index)*f32(s.index+1u));
        let uncertainty=saturate(sqrt(variance)/(.012+luma(mean)));
        let i=PHOTO_BASE+3u*n+index;
        /** Coverage changes are not Monte Carlo noise. Mark subpixel
         * silhouettes so the filter does not re-sharpen an antialiased edge. */
        let j=PHOTO_BASE+2u*n+index;
        let normal=outputPixels[j];
        let first=unpack4x8snorm(normal).xyz;
        let z=p.depth*dot(primary.dir,f[1].xyz);
        let initial=bitcast<f32>(outputPixels[PHOTO_BASE+n+index]);
        let tolerance=.001+select(initial,1.,f[0].w>0.)*(.025+2./photoFocal());
        if (abs(initial-z)>tolerance || (z>0. && dot(first,p.normal)<.6)) {
            outputPixels[j]=normal|0x80000000u;
        }
        let base=unpack4x8unorm(outputPixels[i]).xyz;
        let albedo=base+(p.albedo-base)/f32(s.index+1u);
        outputPixels[i]=pack4x8unorm(vec4f(albedo,uncertainty));
    }
}
