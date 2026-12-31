/** Keep all closest-hit paths in one loop. GPU drivers inline functions,
 * so material decoding and BVH traversal must not be cloned per bounce. */
fn evaluate(q:vec2f,tap:u32,loss:ptr<function,vec4f>,motion:ptr<function,vec3f>,
            directOnly:ptr<function,bool>,hdr:bool,guide:ptr<function,PrimaryGuide>) -> vec4f {
    let emitter=emitterSample(vec2u(q),tap);
    var r=camera(q);
    var result=vec3f(0);
    var weight=1.;
    var depth=1e9;
    for (var i=0u;i<16u;i++) {
        var ray=r;
        var primary:Surface;
        var blocked=vec3f(0);
        var first:Hit;
        var spec=vec3f(0);
        var incoming=vec3f(0);
        var lit=vec3f(0);
        var fill=vec3f(0);
        var reflected=vec4f(0);
        var bed=vec4f(0);
        var scatter=false;
        var glossy=false;
        var glass:GlassRay;
        var throughput=vec3f(0);
        var count=1u;
        /** The optional last segment shares this closest-hit loop. This
         * avoids another inlined BVH traversal on WebGPU and Vulkan. */
        for (var j=0u;j<count || (j==count && top(fill)>.003);j++) {
            let secondary=j>0u;
            let travel=j>=2u && primary.water==0u && !scatter;
            if (j==count) {
                ray=contactSegment(primary,emitter.xy);
            } else if (travel) {
                ray=glass.ray;
            } else if (secondary) {
                var dir=reflect(r.dir,primary.normal);
                var origin=offset(primary);
                var far=1e9;
                if (primary.water!=0u) {
                    origin=primary.pos;
                    if (j==2u) { dir=refract(r.dir,primary.normal,0.75019); }
                } else if (scatter) {
                    dir=diffuseRay(primary.normal,j);
                    far=1.75;
                } else {
                    if (glossy) { dir=glossyRay(primary,-r.dir,vec2u(q),tap); }
                    if (dot(dir,primary.geometric)<=0.) { continue; }
                }
                ray=Ray(origin,dir,0.00008,far);
            }
            let info=trace(ray,false,secondary);
            if (j==count) {
                if (info.id!=MISS) {
                    let removed=fill*contactLoss(info,ray.far);
                    blocked+=removed;
                    lit-=removed*lightTint();
                }
                continue;
            }
            if (!secondary) { first=info; }
            if (info.id==MISS) {
                if (travel) { lit+=throughput*throughSky(ray.dir); }
                if (f[9].y!=0.) { return vec4f(0); }
                continue;
            }
            let h=unpackSurface(ray,info);
            if (f[9].y!=0.) {
                let z=info.t*dot(ray.dir,f[1].xyz);
                return vec4f(attributeColor(h,info,z),1./(z+f[0].w));
            }
            let v = -ray.dir;
            if (!secondary) {
                primary=h;
                if (h.water!=0u) {
                    primary.normal=ripple(h,v);
                    if (fx()==2u) { count=3u; }
                    continue;
                }
            }
            let nv=saturate(dot(h.normal,v));
            let f0=fresnel(h,nv);
            let k=f0*(1.-0.48*h.rough)*h.ao*lightTint();
            let d=reflect(ray.dir,h.normal);
            let env=specSky(d,h.rough);
            let primarySample=select(vec4f(0),emitter,i==0u && !secondary && info.alpha>=.999);
            let sun=direct(h,v,secondary,primarySample,&blocked);
            let diffuseFill=environment(h,v)*h.ao;
            let base=(diffuseFill+sun)*lightTint()+h.emission;
            if ((f[162].z>0. || f[175].y>0.) && h.transmit==0. && any(primarySample!=vec4f(0))) {
                fill=diffuseFill;
            }
            if (secondary) {
                let c=base+env*k;
                if (travel) {
                    throughput*=exp(-glass.sigma*info.t);
                    lit+=throughput*c;
                    if (j<9u && h.transmit>0.) {
                        glass=glassStep(h,ray.dir);
                        throughput*=glass.weight;
                        if (top(throughput)>=.001) { count++; }
                    }
                } else if (scatter) {
                    let falloff=saturate(1.-info.t/1.75);
                    incoming+=c*falloff;
                } else if (j==1u) { reflected=vec4f(c,info.t); }
                else { bed=vec4f(c,info.t); }
            } else {
                spec=k;
                lit=base+spec*env;
                if (h.transmit>0. || h.metal>0.2 || h.rough<0.12 || (fx()==2u && h.rough<0.48 && (nv<0.6 || h.rough<0.24))) {
                    count=2u;
                    incoming=env;
                    glossy=h.transmit==0. && h.rough>=.08 && h.rough<.75 && any(primarySample!=vec4f(0));
                    if (glossy && f[162].z==0.) {
                        let color=sky(d);
                        incoming=color*color;
                        lit+=spec*incoming;
                    }
                    if (h.transmit>0.) {
                        glass=glassStep(h,ray.dir);
                        throughput=glass.weight;
                        if (top(throughput)>=.001) { count=3u; }
                    }
                } else if (fx()==2u && f[175].y==0. && f[162].z==0. && h.rough>=0.48) {
                    count=5u;
                    scatter=true;
                    spec=diffuse(h,f0)*h.ao*0.24;
                }
            }
        }
        if (first.id==MISS) {
            if (hdr) { result+=weight*primarySky(r.dir); }
            else { result+=weight*(sky(r.dir)+vec3f(0.2,0.30,0.44)*f[6].w); }
            break;
        }
        let z=first.t*dot(r.dir,f[1].xyz);
        if (i==0u) {
            depth=z;
            if (hdr) { *guide=primaryGuide(primary,-r.dir,reflected.w); }
            *directOnly=count==1u && first.alpha==1. && primary.water==0u;
            if (f[185].x>0.) { *motion=movedSurface(first); }
        }
        var c=vec3f(0);
        if (primary.water!=0u) {
            c=liquid(primary,-r.dir,reflected,bed);
            if (hdr) { c=displayLight(c); }
        }
        else {
            if (scatter) { lit+=incoming*spec; }
            else if (reflected.w>0.) {
                let delta=(reflected.xyz-incoming)*saturate(1.2-primary.rough*1.6);
                lit+=spec*delta;
                if (glossy) { blocked-=spec*delta/lightTint(); }
            } else if (!glossy && count>=2u && f[162].z==0.) {
                let v=sky(reflect(r.dir,primary.normal));
                lit+=spec*v*v;
            }
            if (!primary.entering && primary.transmit>0.) { lit*=exp(-primary.absorption*first.t); }
            if (hdr) { c=max(vec3f(0),lit); }
            else { c=tone(lit); }
        }
        let fog=1.-exp(-f[5].w*max(0.,z-f[185].z));
        if (!hdr && i==0u && primary.water==0u && first.alpha>=.999) {
            let group=select(0.,select(1.,2.,primary.rough>=.2),glossy);
            let delta=select(vec3f(0),tone(lit+blocked*lightTint())-c,any(blocked!=vec3f(0)));
            *loss=vec4f(delta*(1.-fog),1.+group/128.);
        }
        var mist=f[5].xyz;
        if (hdr) { mist=displayLight(mist); }
        result+=mix(c,mist,fog)*(first.alpha*weight);
        weight*=1.-first.alpha;
        if (weight<0.001) { break; }
        r.near=first.t+max(1e-5,first.t*0.000002);
    }
    let v=atmosphere(r,q,depth,result,hdr,guide);
    if (hdr) { return vec4f(clamp(v,vec3f(0),vec3f(65504)),depth); }
    return vec4f(saturate(v),1./(depth+f[0].w));
}
