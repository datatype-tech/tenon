// Inspect the same hit that feeds lighting. Match port_attribute, including
// the triangle hash, so CPU and GPU images can be compared directly.
fn attributeColor(h:Surface,face:u32,z:f32) -> vec3f {
    switch u32(f[9].y) {
        case 1u: { return sqrt(saturate(h.base)); }
        case 2u: { return h.normal*0.5+0.5; }
        case 3u: { return vec3f(8./(8.+z)); }
        case 4u: { return vec3f(h.rough); }
        case 5u: { return vec3f(h.metal); }
        case 6u: { return vec3f(h.ao); }
        default: {
            var x=face+1u;
            x=(x^(x>>16u))*0x7feb352du;
            x=(x^(x>>15u))*0x846ca68bu;
            return unpack4x8unorm(x^(x>>16u)).zyx;
        }
    }
}

// Keep all closest-hit paths in one loop. GPU drivers inline functions,
// so material decoding and BVH traversal must not be cloned per bounce.
fn evaluate(q:vec2f) -> vec4f {
    var r=camera(q);
    var result=vec3f(0);
    var weight=1.;
    var depth=1e9;
    for (var i=0u;i<16u;i++) {
        var ray=r;
        var primary:Surface;
        var first:Hit;
        var spec=vec3f(0);
        var incoming=vec3f(0);
        var lit=vec3f(0);
        var reflected=vec4f(0);
        var bed=vec4f(0);
        var scatter=false;
        var count=1u;
        for (var j=0u;j<count;j++) {
            let secondary=j>0u;
            if (secondary) {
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
                if (f[9].y!=0.) { return vec4f(0); }
                continue;
            }
            let h=unpackSurface(ray,info);
            if (f[9].y!=0.) {
                let z=info.t*dot(ray.dir,f[1].xyz);
                return vec4f(attributeColor(h,info.id,z),1./(z+f[0].w));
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
            let base=(environment(h,v)*h.ao+direct(h,v,secondary))*lightTint()+h.emission;
            if (secondary) {
                let c=base+env*k;
                if (scatter) {
                    let falloff=saturate(1.-info.t/1.75);
                    incoming+=c*falloff;
                } else if (j==1u) { reflected=vec4f(c,info.t); }
                else { bed=vec4f(c,info.t); }
            } else {
                spec=k;
                lit=base+spec*env;
                if (h.metal>0.2 || h.rough<0.12 || (fx()==2u && h.rough<0.48 && (nv<0.6 || h.rough<0.24))) {
                    count=2u;
                    incoming=env;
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
            } else if (count==2u && f[162].z==0.) {
                let v=sky(reflect(r.dir,primary.normal));
                lit+=spec*v*v;
            }
            c=tone(lit);
        }
        let fog=1.-exp(-f[5].w*max(0.,z-2.6));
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

// Same permutations as sampling.h. A work item owns its entire tile, so
// neither the first fill nor subsequent history reads can race a neighbor.
fn tileSlot(size:vec2u,cycle:u32) -> u32 {
    let four=array<u32,16>(5,15,3,12,0,10,6,9,2,8,7,13,1,11,4,14);
    let three=array<u32,9>(4,0,8,2,6,3,5,1,7);
    if (size.x==size.y) {
        if (size.x==4u) { return four[cycle%16u]; }
        if (size.x==3u) { return three[cycle%9u]; }
        if (size.x==2u) { return (cycle*3u)%4u; }
        return 0u;
    }
    let n=size.x*size.y;
    let mid=(size-1u)/2u;
    return (mid.y*size.x+mid.x+n-cycle%n)%n;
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
    let slot=tileSlot(tile,passIndex+tracking);
    let xy=first+vec2u(slot%tile.x,slot/tile.x);
    let n=xy.x+dims.x*xy.y;
    let pos=vec2f(xy);
    let frame=passIndex/(tile.x*tile.y);
    let mode=u32(f[11].x);
    let count=select(select(1u,2u,mode==3u),4u,mode==4u);
    var c=vec4f(0);
    for (var i=0u;i<count;i++) {
        var delta=vec2f(0.5);
        if (count>1u) { delta=taps[i]; }
        if (mode==2u) { delta=taps[(frame+tracking)%8u]; }
        let s=evaluate(pos+delta);
        c+=vec4f(s.xyz*s.xyz,s.w)/f32(count);
    }
    c=vec4f(sqrt(c.xyz),c.w);
    if (mode==2u && frame>0u) {
        let old=film[n];
        if (abs(old.w-c.w)<0.02*max(c.w,0.001)) {
            c=vec4f(mix(old.xyz,c.xyz,max(0.125,1./f32(frame+1u))),c.w);
        }
    }
    if (tracking!=0u && all(tile==vec2u(1))) {
        film[n]=reproject(xy,c,.65);
    } else if (passIndex==0u && any(tile>vec2u(1))) {
        for (var y=first.y;y<end.y;y++) {
            for (var x=first.x;x<end.x;x++) {
                var value=c;
                if (tracking!=0u && any(vec2u(x,y)!=xy)) {
                    value=reproject(vec2u(x,y),c,.82);
                }
                film[x+dims.x*y]=value;
            }
        }
    } else { film[n]=c; }
}
