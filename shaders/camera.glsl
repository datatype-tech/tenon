/** Motion points from this pixel to the corresponding point in the previous frame. */
vec4 motion(Contact h, vec2 pixel) {
    if (s.history==0) return vec4(0.0,0.0,h.id,0.0);
    Camera c = s.previous;
    vec3 v = h.previous-c.origin.xyz;
    float z = dot(v,c.forward.xyz);
    vec2 xy = vec2(dot(v,c.right.xyz)/dot(c.right.xyz,c.right.xyz),
                   dot(v,c.up.xyz)/dot(c.up.xyz,c.up.xyz));
    if (c.origin.w==0.0) xy /= max(z,1e-5);
    vec2 previous = (vec2(xy.x,-xy.y)*0.5+0.5)*vec2(s.width,s.height);
    return vec4(previous-pixel,h.id,z);
}

/** The environment is at infinity. Project a direction with the old field of view,
 * discarding translation. Jitter is already present in both the ray and its pixel. */
vec2 skyMotion(vec3 direction, vec2 pixel) {
    if (s.history==0 || s.camera.origin.w!=0.0 || s.previous.origin.w!=0.0) return vec2(0);
    Camera p=s.previous;
    if (all(equal(p.forward.xyz,s.camera.forward.xyz)) &&
        all(equal(p.right.xyz,s.camera.right.xyz)) &&
        all(equal(p.up.xyz,s.camera.up.xyz))) return vec2(0);
    float z=dot(direction,p.forward.xyz);
    if (z<=1e-5) return vec2(0);
    vec2 xy=vec2(dot(direction,p.right.xyz)/dot(p.right.xyz,p.right.xyz),
                 -dot(direction,p.up.xyz)/dot(p.up.xyz,p.up.xyz))/z;
    return (xy*0.5+0.5)*vec2(s.width,s.height)-pixel;
}

float rotated(uint seed,uint i,uint stride) {
    return float(((hashBits(seed)>>8u)+i*stride)&16777215u)/16777216.0;
}
vec2 aperturePoint(uint seed,uint i) {
    if ((s.options&16u)==0u) return disk();
    float r=sqrt((float(i)+rotated(seed,i,0u))/float(s.samples*s.aa*s.aa));
    float phi=2.0*PI*rotated(seed+stepKey,i,10368890u);
    return r*vec2(cos(phi),sin(phi));
}
void cameraRay(vec2 pixel, bool jitter, uint rotation, uint index, out vec3 origin, out vec3 dir) {
    Camera c = s.camera;
    if (jitter) pixel += s.jitter.xy;
    vec2 uv = pixel/vec2(s.width,s.height)*2.0-1.0;
    vec3 offset = c.right.xyz*uv.x-c.up.xyz*uv.y;
    origin = c.origin.xyz;
    dir = c.forward.xyz;
    if (c.origin.w>0.0) origin += offset;
    else dir = normalize(dir+offset);
    if (c.lens.x>0.0 && jitter) {
        vec2 aperture = aperturePoint(rotation+2u*stepKey,index)*c.lens.x;
        vec3 focus = origin + dir*(c.lens.y/dot(dir,c.forward.xyz));
        origin += normalize(c.right.xyz)*aperture.x+normalize(c.up.xyz)*aperture.y;
        dir = normalize(focus-origin);
    }
}
