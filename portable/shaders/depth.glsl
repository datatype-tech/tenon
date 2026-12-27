// Color and depth of opaque surfaces, before the water pass. Camera-space Z
// is positive in front of the eye. Use the same near/far planes as world.vert.
uniform sampler2D sceneColor;
uniform sampler2D sceneDepth;
#define effects int(f[12].x)
const float nearPlane=0.04, farPlane=10000.0;
float linearDepth(float d) {
    return orthographic ? mix(nearPlane,farPlane,d) :
        (nearPlane*farPlane)/(nearPlane+(1.0-d)*(farPlane-nearPlane));
}
float depthAt(vec2 coord) {return linearDepth(texture(sceneDepth,coord).r);}
vec2 projected(vec3 p) {
    return 0.5+p.xy*(focal/resolution)/(orthographic?1.0:max(p.z,nearPlane));
}
vec3 oriented(vec3 d) {return vec3(dot(d,rightDir),dot(d,upDir),dot(d,forwardDir));}
vec3 positionAt(vec2 coord,float z) {
    return vec3((coord-0.5)*resolution*(orthographic?1.0:z)/focal,z);
}
float margin(vec2 uv) {return 0.5-max(abs(uv.x-0.5),abs(uv.y-0.5));}
