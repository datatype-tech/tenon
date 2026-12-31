/** Ripple normals, Schlick Fresnel and absorption along the actual
 * underwater ray. The exit and reflected rays do not depend on screen UV. */
fn ripple(h:Surface,eye:vec3f) -> vec3f {
    let time=f[8].x;
    let wind=f[8].y;
    let flow=row(u32(f[12].z)+h.water-1u,0u).z;
    let v=h.pos.xz-vec2f(0,time*flow);
    var n=h.normal;
    let a=sin(dot(v,vec2f(2.32,3.82))+1.7*time);
    let b=sin(dot(v,vec2f(-7.13,8.96))-2.69*time);
    let slope=vec3f(0.038*a-0.04*b,0,0.054*a+0.047*b)*saturate(0.12+0.07*wind);
    let rippled=safe(n+slope);
    if (dot(rippled,eye)>0.001) { n=rippled; }
    return n;
}
fn liquid(h:Surface,eye:vec3f,reflected:vec4f,bed:vec4f) -> vec3f {
    let p=h.pos;
    let id=u32(f[12].z)+h.water-1u;
    let params=row(id,0u);
    let tint=row(id,1u);
    let absorb=row(id,2u).xyz;
    let time=f[8].x;
    let height=params.y-p.y;
    let z=p.z-time*params.z;
    if (params.x==3.) {
        let age=sqrt(max(0.,height)*0.20387)-time;
        let body=noise(vec2f(p.x*7.5,age*3.3));
        let spray=noise(vec2f(p.x*53.,age*6.7));
        return mix(tint.xyz,vec3f(0.92,0.98,1),saturate(0.25*body+0.67*spray));
    }
    var n=h.normal;
    let v=vec2f(p.x,z);
    var foam=0.;
    for (var i=0u;i<u32(f[8].w);i++) {
        let shape=f[16u+i*2u];
        let wake=f[17u+i*2u];
        if (u32(wake.z)!=h.water) { continue; }
        let a=(p.xz-shape.xy)*shape.z;
        let u=0.47-dot(a,wake.xy);
        if (u<0. || u>4.8) { continue; }
        let t=det(wake.xy,a);
        let gain=shape.w*saturate(u*3.)*saturate(1.36-u*0.283);
        foam+=gain*(exp(-123.*sqr(abs(t)-0.35355*u))+0.82*exp(-15.*t*t)*saturate(3.*u-2.));
    }
    let nv=saturate(dot(eye,n));
    let fr=0.035+0.965*pow(1.-nv,5.);
    let dir=reflect(-eye,n);
    var mirror=mix(f[5].xyz,f[4].xyz,saturate(1.44*sqrt(saturate(dir.y))));
    if (f[162].z>0.) { mirror=tone(panorama(dir,0.12)); }
    var base=tint.xyz*(410.+180.*n.x)/255.;
    if (params.x==1.) {
        base=mix(base,vec3f(24,125,134)/255.,saturate(0.43-height*0.63+n.x*0.74));
        foam+=smoothstep(0.28,0.74,-height);
    } else {
        foam+=exp(-0.4*sqr(p.z-tint.w)-0.17*sqr(p.x));
    }
    var shadow=1.;
    if (fx()==2u) {
        if (reflected.w>0.) { mirror=tone(reflected.xyz); }
        let through=refract(-eye,n,0.75019);
        if (bed.w>0.) {
            let trans=exp(-absorb*bed.w);
            let bpos=p+through*bed.w;
            let line=sin(bpos.x*5.2+bpos.z*3.1+2.9*time)+sin(bpos.z*7.1-3.5*time)+
                     0.65*sin(bpos.x*9.3-bpos.z*3.74-1.6*time);
            let caustic=1.+(0.67*exp(-9.*sqr(line))-0.1)*saturate((bed.w-0.1)*1.12)*(1.-f[7].w);
            base=mix(base,tone(bed.xyz)*caustic,trans);
            foam=max(foam,0.49*saturate(1.-4.*bed.w));
        }
        if (f[8].z>0.) {
            shadow=.65+.35*top(transmittance(Ray(offset(h),f[7].xyz,0.00002,1e9)));
        }
    }
    let glint=1./(1.+720.*(1.-saturate(dot(dir,f[7].xyz))));
    var c=mix(base*f[14].z,mirror,fr)+vec3f(0.83,0.95,1)*(0.85*glint+5.*glint*glint)*shadow*(1.-f[7].w);
    c*=shadow*(1.-f[7].w*0.4+f[6].w*0.79);
    let amount=smoothstep(0.64,1.08,noise(v*5.7)+0.43*noise(v*21.5)+foam*0.32);
    return mix(c,vec3f(0.85,0.97,1)*f[14].z,amount*params.w*smoothstep(0.03,0.65,foam));
}
