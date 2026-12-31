/** Per-ray inputs for a linear HDR reconstruction pass. Kept in function
 * memory so ordinary raygen uses the same number of storage bindings. */
struct PrimaryGuide {
    diffuse:vec3f,
    specular:vec3f,
    normal:vec3f,
    roughness:f32,
    distance:f32,
    particle:f32,
}

/** Convert colors authored for the player display to linear radiance. Keep
 * analytic glints finite even when the art direction uses values above one. */
fn displayLight(c:vec3f) -> vec3f {
    let square=saturate(c)*saturate(c);
    return .81*square/max(vec3f(.004),1.-square);
}

fn primarySky(d:vec3f) -> vec3f {
    if (f[4].w==0. && f[162].z>0.) { return panorama(d,0.); }
    return displayLight(sky(d)+vec3f(.2,.30,.44)*f[6].w);
}

fn primaryGuide(h:Surface,v:vec3f,distance:f32) -> PrimaryGuide {
    let cosine=saturate(dot(h.normal,v));
    let f0=mix(vec3f(h.f0),h.base,h.metal);
    let gloss=f0+(max(vec3f(1.-h.rough),f0)-f0)*pow(1.-cosine,5.);
    let base=h.base*((1.-h.metal)*(1.-h.transmit));
    return PrimaryGuide(saturate(base),saturate(gloss),h.normal,saturate(h.rough),distance,0.);
}
