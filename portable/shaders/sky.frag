in vec2 tex;
out vec4 result;
void main() {
    vec2 p=(tex-0.5)*resolution/focal;
    vec3 ray=orthographic?forwardDir:normalize(forwardDir+rightDir*p.x+upDir*p.y);
    result=vec4(skyDisplay(ray),1.0);
}
