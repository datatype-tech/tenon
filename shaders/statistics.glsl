/** Ray generation writes one scalar per pixel. The spatial pass and reconstruction
 * reuse the first vec4 plane for filtered or raw HDR, respectively. */
layout(std430, set=0, binding=4) writeonly buffer Moments { float variance[]; };

void observe(inout vec2 stats, vec3 color, uint index) {
    float value=dot(color,vec3(0.2126,0.7152,0.0722));
    float residual=value-stats.x;
    stats.x+=residual/float(index+1u);
    stats.y+=residual*(value-stats.x);
}

void storeMoment(vec2 stats, uint i, uint count) {
    uint offset=(s.options&(128u|FILM_GUIDES))!=0u ? 4u*tile.size.x*tile.size.y : 0u;
    variance[i+offset]=count>1u ? max(0.0,stats.y)/(float(count)*float(count-1u)) : 0.0;
}
