fn fresnel(h:Surface,angle:f32) -> vec3f {
    let v=1.0-saturate(angle);
    return mix(mix(vec3f(0.04),h.base,h.metal),vec3f(1),v*v*v*v*v);
}
fn diffuse(h:Surface,spec:vec3f) -> vec3f {
    return (1.-spec)*h.base*(1.-h.metal);
}

fn direct(h:Surface,eye:vec3f,secondary:bool) -> vec3f {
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
            if (lamp.w==3.) { gain*=saturate(c)*cone.x*cone.y; }
            if (lamp.w==2.) { gain*=smoothstep(cone.y,cone.x,c); }
        }
        let nl=dot(n,l);
        if (nl<=0. || gain<=0. || dot(h.geometric,l)<=0.) { continue; }
        if (lamp.w==0. || (fx()>0u && !secondary)) {
            if (trace(Ray(offset(h),l,0.00002,far-0.0002),true,true).id!=MISS) { continue; }
        }
        let halfDir=safe(l+eye);
        let nh=saturate(dot(n,halfDir));
        let a2=sqr(max(h.rough*h.rough,clamp(0.35*spread,0.006,1.)));
        let b=1.+nh*nh*(a2-1.);
        let g=0.5/max(1e-6,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
        let spec=fresnel(h,dot(eye,halfDir));
        let brdf=diffuse(h,spec)+spec*(g*a2/(b*b));
        sum+=power.xyz*(gain*nl/PI)*brdf;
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
