/** Transform world rays to the camera coordinates used by particle records. */
fn particleVector(v: vec3f) -> vec3f {
    return vec3f(dot(v,f[2].xyz),dot(v,f[3].xyz),dot(v,f[1].xyz));
}
fn volumeInSegment(center: vec3f,r2: f32,ray: Ray) -> bool {
    let delta=center-ray.org;
    let q=delta-ray.dir*clamp(dot(delta,ray.dir),ray.near,ray.far);
    return dot(q,q)<=r2;
}

/** RGB is in-scattered or emitted radiance. Alpha is transmission. A shadow
 * ray ignores purely emissive particles and stops at the sampled lamp. */
fn photoMedium(segment: Ray,shadow: bool) -> vec4f {
    let count=u32(f[13].x);
    let table=TABLE+u32(f[13].y)*MATERIAL_STRIDE;
    let ray=Ray(particleVector(segment.org-f[0].xyz),particleVector(segment.dir),
                segment.near,segment.far);
    var tau=0.;
    var radiance=vec3f(0);
    for (var group=0u;group<count;group+=16u) {
        let bounds=f[table+(group/4u)*MATERIAL_STRIDE+16u];
        if (!volumeInSegment(bounds.xyz,bounds.w,ray)) { continue; }
        for (var i=group;i<min(count,group+16u);i++) {
            let slot=table+(i/4u)*MATERIAL_STRIDE+(i%4u)*4u;
            let energy=f[slot+2u];
            if (shadow && energy.w<=0.) { continue; }
            let center=f[slot];
            let axis=f[slot+1u];
            if (!volumeInSegment(center.xyz,sqr(center.w/axis.w),ray)) { continue; }
            let amount=abs(energy.w)*opticalDepth(center,axis,ray);
            tau+=amount;
            if (!shadow) { radiance+=energy.xyz*amount; }
        }
    }
    let transmission=exp(-tau);
    return vec4f(radiance*((1.-transmission)/max(tau,1e-8)),transmission);
}
