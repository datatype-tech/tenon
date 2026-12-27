out vec2 tex;
void main() {
    tex=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(tex*2.0-1.0,0.0,1.0);
}
