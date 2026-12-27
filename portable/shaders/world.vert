layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 uv;
layout(location=3) in ivec2 tags;
uniform int phase;
out vec3 world;
out vec3 n;
out vec4 coord;
flat out ivec2 surface;
void main() {
    vec3 d=pos-eye;
    float z=dot(d,forwardDir);
    vec2 xy=vec2(dot(d,rightDir),dot(d,upDir))*2.0*focal/resolution;
    const float nearZ=0.04,farZ=10000.0;
    float a=(farZ+nearZ)/(farZ-nearZ);
    gl_Position=orthographic?vec4(xy,(2.0*z-farZ-nearZ)/(farZ-nearZ),1.0):
        vec4(xy,a*z-(a+1.0)*nearZ,z);
    if((phase==1 && tags.y!=0) || (phase==2 && tags.y==0))
        gl_Position=vec4(0.0,0.0,2.0,1.0);
    n=normal;
    world=pos;
    coord=uv;
    surface=tags;
}
