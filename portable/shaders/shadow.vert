layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 uv;
layout(location=3) in ivec2 tags;
out vec3 n;
out vec3 world;
out vec4 coord;
flat out ivec2 surface;
void main() {
    gl_Position=tags.y==0?vec4(lightProjection(pos),1.0):vec4(0.0,0.0,2.0,1.0);
    world=pos;
    n=normal;
    coord=uv;
    surface=tags;
}
