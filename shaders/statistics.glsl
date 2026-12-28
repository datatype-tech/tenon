// Ray generation writes one scalar per pixel. When the spatial pass is
// enabled, its vec4 output occupies the first part of the same allocation.
layout(std430, set=0, binding=4) writeonly buffer Moments { float variance[]; };

void observe(inout vec2 stats, vec3 color, uint index) {
    float value=dot(color,vec3(0.2126,0.7152,0.0722));
    float residual=value-stats.x;
    stats.x+=residual/float(index+1u);
    stats.y+=residual*(value-stats.x);
}

void storeMoment(vec2 stats, uint i, uint count) {
    uint offset=(s.options&128u)!=0u ? 4u*tile.size.x*tile.size.y : 0u;
    variance[i+offset]=max(0.0,stats.y)/float(count*(count-1u));
}
