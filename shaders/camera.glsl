// Motion points from this pixel to the corresponding point in the previous frame.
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

void cameraRay(vec2 pixel, bool jitter, out vec3 origin, out vec3 dir) {
    Camera c = s.camera;
    if (jitter) pixel += s.jitter.xy;
    vec2 uv = pixel/vec2(s.width,s.height)*2.0-1.0;
    vec3 offset = c.right.xyz*uv.x-c.up.xyz*uv.y;
    origin = c.origin.xyz;
    dir = c.forward.xyz;
    if (c.origin.w>0.0) origin += offset;
    else dir = normalize(dir+offset);
    if (c.lens.x>0.0 && jitter) {
        vec2 aperture = disk()*c.lens.x;
        vec3 focus = origin + dir*(c.lens.y/dot(dir,c.forward.xyz));
        origin += normalize(c.right.xyz)*aperture.x+normalize(c.up.xyz)*aperture.y;
        dir = normalize(focus-origin);
    }
}
