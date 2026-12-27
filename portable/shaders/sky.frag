in vec2 tex;
out vec4 result;
void main() {
    vec2 p=(tex-0.5)*resolution/focal;
    vec3 ray=orthographic?forwardDir:normalize(forwardDir+rightDir*p.x+upDir*p.y);
    if (hasDome() && climate==0) result=vec4(domeDisplay(ray,0.0),1.0);
    else result=vec4(atmosphere(ray,true),1.0);
}
