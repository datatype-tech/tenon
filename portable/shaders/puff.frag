flat in vec4 center;
flat in vec4 axis;
flat in vec4 energy;
in vec2 ndc;
out vec4 result;

vec3 compress(vec3 v) {
    return v+axis.xyz*((axis.w-1.0)*dot(v,axis.xyz));
}
float integral(float t,float c) {
    return t*(c*c+t*t*(0.2*t*t-(2.0/3.0)*c));
}
// Integrate the compact ellipsoidal volume along the visible ray segment.
// Depth test its front so water can occlude it without sampling the active FBO.
void main() {
    vec2 xy=ndc*resolution*(0.5/focal);
    vec3 ray=orthographic?vec3(0.0,0.0,1.0):normalize(vec3(xy,1.0));
    vec3 origin=orthographic?vec3(xy,0.0):vec3(0.0);
    vec3 delta=compress(origin-center.xyz);
    vec3 d=compress(ray);
    float inv=1.0/dot(d,d);
    float at=-dot(delta,d)*inv;
    vec3 closest=delta+at*d;
    float c=1.0-dot(closest,closest)/(center.w*center.w);
    if(c<=0.0) discard;
    float factor=sqrt(inv), span=sqrt(c), k=1.0/(factor*center.w);
    float limit=effects>0?depthAt(0.5*ndc+0.5):farPlane;
    float lo=max(-span,(nearPlane/ray.z-at)*k);
    float hi=min(span,(limit/ray.z-at)*k);
    if(lo>=hi) discard;
    float depth=max(0.0,integral(hi,c)-integral(lo,c))*0.9375*factor;
    float alpha=1.0-exp(-abs(energy.w)*depth);
    float z=clamp((at-span/k)*ray.z,nearPlane,farPlane);
    gl_FragDepth=orthographic?(z-nearPlane)/(farPlane-nearPlane):
        farPlane/(farPlane-nearPlane)*(1.0-nearPlane/z);
    vec3 linearRGB=max(energy.rgb,vec3(0.0));
    result=vec4(sqrt(linearRGB/(0.81+linearRGB))*alpha,alpha);
}
