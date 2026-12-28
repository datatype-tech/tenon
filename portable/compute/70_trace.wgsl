// Keep all closest-hit paths in one loop. GPU drivers inline functions,
// so material decoding and BVH traversal must not be cloned per bounce.
fn evaluate(q:vec2f,tap:u32,loss:ptr<function,vec4f>) -> vec4f {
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
        var reflected=vec4f(0);
        var bed=vec4f(0);
        var scatter=false;
        var glass:GlassRay;
        var throughput=vec3f(0);
        var count=1u;
        for (var j=0u;j<count;j++) {
            let secondary=j>0u;
            let travel=j>=2u && primary.water==0u && !scatter;
            if (travel) {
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
                } else if (dot(dir,primary.geometric)<=0.) { continue; }
                ray=Ray(origin,dir,0.00008,far);
            }
            let info=trace(ray,false,secondary);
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
            let base=(environment(h,v)*h.ao+sun)*lightTint()+h.emission;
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
            result+=weight*(sky(r.dir)+vec3f(0.2,0.30,0.44)*f[6].w);
            break;
        }
        let z=first.t*dot(r.dir,f[1].xyz);
        if (i==0u) { depth=z; }
        var c=vec3f(0);
        if (primary.water!=0u) { c=liquid(primary,-r.dir,reflected,bed); }
        else {
            if (scatter) { lit+=incoming*spec; }
            else if (reflected.w>0.) {
                lit+=spec*(reflected.xyz-incoming)*saturate(1.2-primary.rough*1.6);
            } else if (count>=2u && f[162].z==0.) {
                let v=sky(reflect(r.dir,primary.normal));
                lit+=spec*v*v;
            }
            if (!primary.entering && primary.transmit>0.) { lit*=exp(-primary.absorption*first.t); }
            c=tone(lit);
        }
        let fog=1.-exp(-f[5].w*max(0.,z-2.6));
        if (i==0u && primary.water==0u && first.alpha>=.999) {
            *loss=vec4f(select(vec3f(0),tone(lit+blocked*lightTint())-c,top(blocked)>0.)*(1.-fog),1.);
        }
        result+=mix(c,f[5].xyz,fog)*(first.alpha*weight);
        weight*=1.-first.alpha;
        if (weight<0.001) { break; }
        r.near=first.t+max(1e-5,first.t*0.000002);
    }
    let v=atmosphere(r,q,depth,result);
    return vec4f(saturate(v),1./(depth+f[0].w));
}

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
    // The host packs the current ray slot above the coverage mask.
    let slot=u32(f[179u+tile.y][tile.x-1u])>>16u;
    let xy=first+vec2u(slot%tile.x,slot/tile.x);
    let n=xy.x+dims.x*xy.y;
    let pos=vec2f(xy);
    let sweep=u32(f[13].w);
    let frame=passIndex/sweep;
    let mode=u32(f[11].x);
    // Keep fractional edge tiles on the same AA phase as full tiles.
    if (mode==2u && passIndex%sweep>=tile.x*tile.y) { return; }
    let count=select(select(1u,2u,mode==3u),4u,mode==4u);
    var c=vec4f(0);
    var loss=vec4f(0);
    for (var i=0u;i<count;i++) {
        let tap=select(i,(frame+tracking)%8u,mode==2u);
        let delta=select(vec2f(0.5),taps[tap],mode>=2u);
        var hidden=vec4f(0);
        let s=evaluate(pos+delta,select(8u,tap,shadowGuide()),&hidden);
        loss+=hidden/f32(count);
        c+=vec4f(s.xyz*s.xyz,s.w)/f32(count);
    }
    // A static silhouette straddles different depths. Integrate *all*
    // subpixel hits in the same light space as SSAA. Depth rejection
    // belongs to motion reprojection, which starts a fresh sweep.
    if (mode==2u && frame>0u) {
        let old=film[n];
        let a=max(0.125,1./f32(frame+1u));
        c=mix(vec4f(old.xyz*old.xyz,old.w),c,a);
        if (shadowGuide()) { loss=mix(lossAt(n),loss,a); }
    }
    if (shadowGuide()) { saveLoss(n,loss); }
    c=vec4f(sqrt(c.xyz),c.w);
    if (tracking!=0u && f[13].w==1.) {
        film[n]=reproject(xy,c,.65);
    } else if (passIndex==0u && any(tile>vec2u(1))) {
        for (var y=first.y;y<end.y;y++) {
            for (var x=first.x;x<end.x;x++) {
                film[x+dims.x*y]=c;
                if (shadowGuide()) { saveLoss(x+dims.x*y,loss); }
            }
        }
    } else { film[n]=c; }
}
