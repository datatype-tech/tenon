/** Reflection is shaded by the existing specular lobe. Keep one bounded
 * transmission path in evaluate(), sharing its traversal and surface decode. */
struct GlassRay {
    ray: Ray,
    weight: vec3f,
    sigma: vec3f,
}

fn bend(d:vec3f,n:vec3f,eta:f32) -> vec4f {
    let nv=saturate(-dot(d,n));
    let k=1.-eta*eta*(1.-nv*nv);
    if (k<0.) { return vec4f(d+2.*nv*n,1.); }
    return vec4f(safe(eta*d+(eta*nv-sqrt(k))*n),-1.);
}

fn glassStep(h:Surface,dir:vec3f) -> GlassRay {
    let eta=select(h.ior,1./h.ior,h.entering);
    var outgoing=bend(dir,h.normal,eta);
    if (dot(outgoing.xyz,h.geometric)*outgoing.w<=0.) {
        outgoing=bend(dir,h.geometric,eta);
    }
    let t=select(1.-saturate(-dot(dir,h.normal)),0.,h.ior==1.);
    let gain=(1.-h.metal)*h.transmit*(1.-h.f0)*(1.-t*t*t*t*t);
    let tint=select(vec3f(1),saturate(h.base),h.entering && outgoing.w<0.);
    let origin=h.pos+h.geometric*outgoing.w*max(4e-5,1.5e-6*top(abs(h.pos)));
    let inside=h.entering==(outgoing.w<0.);
    return GlassRay(Ray(origin,outgoing.xyz,.00008,1e9),gain*tint,select(vec3f(0),h.absorption,inside));
}

fn throughSky(d:vec3f) -> vec3f {
    if (f[162].z>0.) { return panorama(d,0.); }
    let c=sky(d);
    return c*c;
}
