in vec2 tex;
out vec4 result;
uniform sampler2D overlay;
void main() { result=texture(overlay,vec2(tex.x,1.0-tex.y)); }
