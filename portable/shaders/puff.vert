uniform sampler2D paints;
flat out vec4 center;
flat out vec4 axis;
flat out vec4 energy;
out vec2 ndc;

void main() {
    int i=gl_VertexID/6, corner=gl_VertexID%6;
    ivec2 slot=ivec2((i%4)*4,int(f[13].y)+i/4);
    center=texelFetch(paints,slot,0);
    axis=texelFetch(paints,slot+ivec2(1,0),0);
    energy=texelFetch(paints,slot+ivec2(2,0),0);
    vec4 bounds=texelFetch(paints,slot+ivec2(3,0),0);
    bool right=corner==1||corner==2||corner==4;
    bool top=corner==2||corner==4||corner==5;
    ndc=vec2(right?bounds.z:bounds.x,top?bounds.w:bounds.y);
    gl_Position=vec4(ndc,0.0,1.0);
}
