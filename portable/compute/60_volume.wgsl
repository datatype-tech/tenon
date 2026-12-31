fn integral(t:f32,c:f32) -> f32 {
    return t*(c*c+t*t*(0.2*t*t-(2./3.)*c));
}
fn opticalDepth(center: vec4f,axis: vec4f,ray: Ray) -> f32 {
    let k=axis.xyz*(axis.w-1.);
    let delta=ray.org-center.xyz;
    let p=delta+k*dot(delta,axis.xyz);
    let v=ray.dir+k*dot(ray.dir,axis.xyz);
    let inv=1./dot(v,v);
    let t = -dot(p,v)*inv;
    let close=p+t*v;
    let a=1.-dot(close,close)/sqr(center.w);
    if (a<=0.) { return 0.; }
    let factor=sqrt(inv);
    let span=sqrt(a);
    let scale=1./(factor*center.w);
    let lo=max(-span,(ray.near-t)*scale);
    let hi=min(span,(ray.far-t)*scale);
    if (lo>=hi) { return 0.; }
    return max(0.,integral(hi,a)-integral(lo,a))*0.9375*factor;
}
fn clouds(q:vec2f,depth:f32,color:vec3f,hdr:bool,guide:ptr<function,PrimaryGuide>) -> vec3f {
    var c=color;
    let ortho=f[0].w>0.;
    let xy=pixel(q);
    let eye=select(vec3f(0),vec3f(xy,0),ortho);
    let d=select(safe(vec3f(xy,1)),vec3f(0,0,1),ortho);
    let ndc=(q/vec2f(screen())-0.5)*vec2f(2,-2);
    for (var i=0u;i<u32(f[13].x);i++) {
        let slot=TABLE+(u32(f[13].y)+i/4u)*MATERIAL_STRIDE+(i%4u)*4u;
        let bounds=f[slot+3u];
        if (any(ndc<bounds.xy)||any(ndc>bounds.zw)) { continue; }
        let center=f[slot];
        let axis=f[slot+1u];
        let e=f[slot+2u];
        let optical=opticalDepth(center,axis,Ray(eye,d,0.04/d.z,depth/d.z));
        let alpha=1.-exp(-abs(e.w)*optical);
        if (hdr) {
            if (alpha>0.) { (*guide).particle=1.; }
            c=mix(c,e.xyz,alpha);
        } else { c=mix(c,tone(e.xyz),alpha); }
    }
    return c;
}

fn beam(ray:Ray,stop:f32,i:u32) -> f32 {
    let bulb=f[i];
    let axis=f[i+1u];
    let cone=f[i+3u];
    let m=ray.org-bulb.xyz;
    let b=dot(m,ray.dir);
    let q=dot(m,m);
    let h=dot(m,axis.xyz);
    let v=dot(ray.dir,axis.xyz);
    let outer=select(0.0,cone.y,bulb.w==2.0);
    let closest=max(0.,q-b*b);
    let disc=axis.w-closest;
    if (disc<=0.) { return 0.; }
    var lo=max(0.04,-b-sqrt(disc));
    var hi=min(stop,-b+sqrt(disc));
    if (lo>=hi) { return 0.; }
    if (outer>0.) {
        if (v>0.) { lo=max(lo,-h/v); }
        else if (v<0.) { hi=min(hi,-h/v); }
        else if (h<=0.) { return 0.; }
        let k=outer*outer;
        let a=v*v-k;
        let l=h*v-k*b;
        let c=h*h-k*q;
        let det0=l*l-a*c;
        if (abs(a)<1e-6) {
            if (l>0.) { lo=max(lo,-0.5*c/l); }
            else if (l<0.) { hi=min(hi,-0.5*c/l); }
            else if (c<0.) { return 0.; }
        } else if (det0<=0.) {
            if (a<0.) { return 0.; }
        } else {
            let center = -l/a;
            let span=sqrt(det0)/abs(a);
            if (a<0.) {
                lo=max(lo,center-span);
                hi=min(hi,center+span);
            } else if (v>0.) { lo=max(lo,center+span); }
            else { hi=min(hi,center-span); }
        }
        if (lo>=hi) { return 0.; }
    }
    let radius=sqrt(closest+max(0.04,sqr(f[i+2u].w)));
    let first=(lo+b)/(radius+abs(lo+b));
    let stride=((hi+b)/(radius+abs(hi+b))-first)*0.25;
    var sum=0.;
    for (var j=0;j<4;j++) {
        let u=first+(f32(j)+0.5)*stride;
        let t=1.-abs(u);
        let x=radius*u/t;
        let at=x-b;
        let r2=max(1e-6,closest+x*x);
        let r=sqrt(r2);
        var spot=1.;
        if (outer>0.) { spot=smoothstep(outer,cone.x,(h+v*at)/r); }
        let weight=saturate(1.-r2/axis.w);
        let p=max(0.4356,1.1156+0.68*x/r);
        let trans=exp(-f[5].w*(r+max(0.,at-cone.w)));
        sum+=(weight*weight*spot*trans)/(p*sqrt(p)*(t*t+u*u));
    }
    return 0.070377*sum*stride*f[5].w*cone.z/radius;
}
fn atmosphere(ray:Ray,q:vec2f,depth:f32,c:vec3f,hdr:bool,guide:ptr<function,PrimaryGuide>) -> vec3f {
    var v=c;
    if (f[13].x>0.) { v=clouds(q,depth,v,hdr,guide); }
    if (fx()==2u && f[14].w>0. && f[5].w>0.) {
        let stop=depth/max(0.001,dot(ray.dir,f[1].xyz));
        var sum=vec3f(0);
        for (var i=0u;i<u32(f[8].z);i++) {
            let slot=32u+4u*i;
            if (f[slot+3u].z>0.) { sum+=f[slot+2u].xyz*beam(ray,stop,slot); }
        }
        if (hdr) { v+=sum; }
        else { v=sqrt(v*v+(1.-v*v)*sum/(0.81+sum)); }
    }
    return v;
}
