float primitiveDensity(float t, float c) {
    return t*(c*c+t*t*(0.2*t*t-(2.0/3.0)*c));
}

float optical(Volume v, vec3 origin, vec3 d, float near, float far) {
    vec3 delta = origin-v.center.xyz;
    if (v.axis.w<1.0) {
        vec3 axis = v.axis.xyz;
        delta += axis*((v.axis.w-1.0)*dot(axis,delta));
        d += axis*((v.axis.w-1.0)*dot(axis,d));
    }
    float inv = 1.0/dot(d,d), at = -dot(delta,d)*inv;
    vec3 closest = delta+d*at;
    float c = 1.0-dot(closest,closest)/(v.center.w*v.center.w);
    if (c<=0.0) return 0.0;
    float span = sqrt(c), factor = sqrt(inv), k = 1.0/(factor*v.center.w);
    float a = max(-span,(near-at)*k), b = min(span,(far-at)*k);
    if (a>=b) return 0.0;
    return max(0.0,primitiveDensity(b,c)-primitiveDensity(a,c))*(15.0/16.0)*factor;
}

float medium(vec3 origin, vec3 dir, float near, float far, bool shadow, out vec3 source) {
    float total = 0.0;
    vec3 sum = vec3(0);
    source = sum;
    if (shadow && s.smokeCount==0u) return 1.0;
    for (uint i=0u; i<s.volumeCount; i+=16u) {
        vec4 bound = s.bounds[i/16u];
        vec3 delta = bound.xyz-origin;
        vec3 q = delta-dir*clamp(dot(delta,dir),near,far);
        if (dot(q,q)>bound.w) continue;
        for (uint j=i; j<min(i+16u,s.volumeCount); ++j) {
            Volume v = s.volumes[j];
            if (shadow && v.energy.w<=0.0) continue;
            float tau = abs(v.energy.w)*optical(v,origin,dir,near,far);
            total += tau;
            if (!shadow) sum += v.energy.rgb*tau;
        }
    }
    float transmission = exp(-total);
    source = sum*((1.0-transmission)/max(total,1e-8));
    return transmission;
}
