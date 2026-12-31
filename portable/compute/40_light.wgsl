fn fresnel(h:Surface,angle:f32) -> vec3f {
    let v=select(1.0-saturate(angle),0.,h.ior==1. && h.metal==0.);
    return mix(mix(vec3f(h.f0),h.base,h.metal),vec3f(1),v*v*v*v*v);
}
fn diffuse(h:Surface,spec:vec3f) -> vec3f {
    return (1.-spec)*h.base*((1.-h.metal)*(1.-h.transmit));
}

/** Disk and rectangular offsets match trace_emitter in lights.c. */
fn emitterSample(q:vec2u,tap:u32) -> vec4f {
    if (tap>=8u || fx()!=2u) { return vec4f(0); }
    let a=(q.x*47375u+q.y*38237u)&65535u;
    let b=(q.x*29198u+q.y*43899u)&65535u;
    let turn=(tap&2u)!=0u;
    let shift=select(0u,32768u,turn)+select(0u,16384u,(tap&4u)!=0u);
    let angle=f32(b+shift/2u)*(2.*PI/65536.);
    let r=sqrt((f32((a+shift)&65535u)+.5)/65536.);
    let uv=(vec2f(vec2u(a,b)^vec2u(select(0u,32768u,(tap&4u)!=0u)))+.5)/32768.-1.;
    let sample=vec4f(r*vec2f(cos(angle),sin(angle)),select(uv,vec2f(-uv.y,uv.x),turn));
    return select(sample,-sample,(tap&1u)!=0u);
}

fn emitterRay(h:Surface,l:vec3f,far:f32,slot:u32,sample:vec4f) -> Ray {
    let kind=f[slot].w;
    let radius=f[slot+2u].w;
    if (all(sample==vec4f(0)) || (kind!=3. && radius<=0.)) {
        return Ray(offset(h),l,0.00002,far-0.0002);
    }
    let p=select(sample.xy*radius,sample.zw*f[slot+3u].xy*.5,kind==3.);
    let axis=select(l,f[slot+1u].xyz,kind==3.);
    let x=safe(cross(select(vec3f(1,0,0),vec3f(0,1,0),abs(axis.y)<.99),axis));
    let delta=l*select(far,1.,kind==0.)+(x*p.x+cross(axis,x)*p.y);
    let lengthToLight=select(length(delta),far,kind==0.);
    return Ray(offset(h),safe(delta),0.00002,lengthToLight-0.0002);
}

fn direct(h:Surface,eye:vec3f,secondary:bool,sample:vec4f,blocked:ptr<function,vec3f>) -> vec3f {
    let n=h.normal;
    let nv=max(0.001,dot(n,eye));
    var sum=vec3f(0);
    for (var i=0u;i<u32(f[8].z);i++) {
        let slot=32u+i*4u;
        let lamp=f[slot];
        let axis=f[slot+1u];
        let power=f[slot+2u];
        let cone=f[slot+3u];
        var l = -axis.xyz;
        var far=1e9;
        var spread=power.w;
        var gain=1.-0.72*f[7].w;
        if (lamp.w>0.) {
            let delta=lamp.xyz-h.pos;
            let d2=dot(delta,delta);
            if (d2>=axis.w || d2<1e-8) { continue; }
            far=sqrt(d2);
            l=delta/far;
            gain=sqr(1.-d2/axis.w)/(d2+spread*spread+0.015);
            spread/=far;
            let c = -dot(axis.xyz,l);
            if (lamp.w==3.) {
                gain=saturate(c)/max(0.01,d2);
                spread=max(spread,sqrt(cone.x*cone.y/PI)/far);
            }
            if (lamp.w==2.) { gain*=smoothstep(cone.y,cone.x,c); }
        }
        let nl=dot(n,l);
        if (nl<=0. || gain<=0. || dot(h.geometric,l)<=0.) { continue; }
        var visibility=vec3f(1);
        let guide=any(sample!=vec4f(0)) && (lamp.w==3. || power.w>0.);
        if (lamp.w==0. || fx()>select(0u,1u,secondary)) {
            let shadow=emitterRay(h,l,far,slot,sample);
            if (dot(h.geometric,shadow.dir)<=0.) { visibility=vec3f(0); }
            else { visibility=transmittance(shadow); }
            if (top(visibility)==0. && !guide) { continue; }
        }
        let halfDir=safe(l+eye);
        let nh=saturate(dot(n,halfDir));
        let a2=sqr(max(h.rough*h.rough,clamp(0.35*spread,0.006,1.)));
        let b=1.+nh*nh*(a2-1.);
        let g=0.5/max(1e-6,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
        let spec=fresnel(h,dot(eye,halfDir));
        let brdf=diffuse(h,spec)+spec*(g*a2/(b*b));
        let light=power.xyz*(gain*nl/PI)*brdf;
        if (guide) { *blocked+=light*(1.-visibility); }
        sum+=light*visibility;
    }
    return sum;
}
fn environment(h:Surface,eye:vec3f) -> vec3f {
    let n=h.normal;
    let nv=saturate(dot(n,eye));
    var fill=mix(vec3f(0.075,0.075,0.10),vec3f(0.31,0.36,0.47),saturate(n.y*0.5+0.5))*sqr(f[14].z);
    if (f[162].z>0.) { fill=diffuseSky(n); }
    return diffuse(h,fresnel(h,nv))*probes(h.pos,n,fill);
}

fn specSky(d:vec3f,rough:f32) -> vec3f {
    if (f[162].z>0.) { return panorama(d,rough); }
    return vec3f(0);
}
fn lightTint() -> vec3f {
    return mix(vec3f(1),vec3f(0.56,0.73,0.96),f[7].w)+vec3f(0.51,0.69,0.9)*f[6].w;
}
fn diffuseRay(n:vec3f,idx:u32) -> vec3f {
    let reference=select(vec3f(0,1,0),vec3f(0,0,1),abs(n.y)>0.95);
    let t=safe(cross(n,reference));
    let side=select(t,cross(n,t),idx>2u);
    return safe(side*select(-1.,1.,(idx&1u)==0u)+n*0.65);
}

/** Use a shorter segment and a smaller correction when baked GI already
 * includes low-frequency occlusion. No screen coordinates enter the query. */
fn contactSegment(h:Surface,disk:vec2f) -> Ray {
    let n=h.geometric;
    let x=safe(cross(select(vec3f(1,0,0),vec3f(0,1,0),abs(n.y)<.99),n));
    let z=sqrt(saturate(1.-dot(disk,disk)));
    let d=cross(n,x)*disk.x-x*disk.y+n*z;
    return Ray(offset(h),d,.00008,select(1.2,.46,f[175].y>0.));
}

fn contactLoss(info:Hit,radius:f32) -> f32 {
    let material=verts[faces[3u*info.id]].material;
    let solid=info.alpha*(1.-row(material,18u).x)*(1.-saturate(top(row(material,1u).xyz)));
    return solid*sqr(1.-info.t/radius)*select(.82,.58,f[175].y>0.);
}
