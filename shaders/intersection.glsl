struct Contact {
    vec3 p, n, previous, geometric;
    vec4 coordinate;
    int material;
    float id, variance;
    MapCone footprint;
};

void surfaceDetail(inout Contact h, Vertex a, Vertex b, Vertex c, vec3 dir) {
    vec3 ab = b.position.xyz-a.position.xyz, ac = c.position.xyz-a.position.xyz;
    vec4 du = b.coordinate-a.coordinate, dv = c.coordinate-a.coordinate;
    float sampleHeight = s.jitter.w>1.0 ? s.jitter.w : float(s.height);
    float width = 2.0*length(s.camera.up.xyz)/sampleHeight;
    if (s.camera.origin.w==0.0) width *= hit.x;
    h.footprint = projectedCone(ab,ac,dir,du,dv,width);
    uvec4 t = s.materials[h.material].maps[3];
    if (t.y==0u) return;
    vec2 u = (t.w&MAP_UV1)!=0u ? du.zw : du.xy;
    vec2 w = (t.w&MAP_UV1)!=0u ? dv.zw : dv.xy;
    if ((t.w&MAP_TRANSFORM)!=0u) {
        Mapping op=s.mapping[h.material][3];
        u=uvVector(op,u);
        w=uvVector(op,w);
    }
    float det=u.x*w.y-u.y*w.x;
    if (abs(det)<1e-12) return;
    vec3 dx = (ab*w.y-ac*u.y)/det;
    vec3 tangent = dx-h.n*dot(dx,h.n);
    if (dot(tangent,tangent)<1e-20) return;
    tangent = normalize(tangent);
    vec3 bitangent = cross(h.n,tangent);
    if (dot(cross(ab,ac),h.n)*det<0.0) bitangent *= -1.0;
    vec3 q = sampleMap(h.material,3,t,h.coordinate,h.footprint,false)*2.0-1.0;
    vec3 mapped = normalize((tangent*q.x+bitangent*q.y)*strength(t)+h.n*q.z);
    if (dot(mapped,h.geometric)<=0.0) return;
    h.n = mapped;
    if ((t.w&16u)!=0u || all(equal(t.yz,uvec2(1))) || q.z<=0.) return;
    float area=abs(det)*width*width*float(t.y)*float(t.z)/max(abs(dot(cross(ab,ac),dir)),1e-16);
    float lost=.984375-dot(q,q);
    float rate=strength(t);
    h.variance=clamp(area-1.,0.,1.)*clamp(.25*lost*rate*rate,0.,.125);
}

Contact contact(vec3 origin, vec3 direction) {
    uint base = uint(hit.w)*3u;
    Vertex a = vertices[base];
    Vertex b = vertices[base+1];
    Vertex c = vertices[base+2];
    vec3 w = vec3(1.0-hit.y-hit.z, hit.y, hit.z);
    Contact h;
    h.p = origin + hit.x*direction;
    vec3 shading = a.normal.xyz*w.x + b.normal.xyz*w.y + c.normal.xyz*w.z;
    h.geometric = normalize(cross(b.position.xyz-a.position.xyz, c.position.xyz-a.position.xyz));
    h.n = dot(shading,shading)>0.0 ? normalize(shading) : h.geometric;
    if (dot(h.geometric,h.n)<0.0) h.geometric = -h.geometric;
    h.previous = s.history==2 ? a.previous.xyz*w.x+b.previous.xyz*w.y+c.previous.xyz*w.z : h.p;
    h.coordinate = a.coordinate*w.x+b.coordinate*w.y+c.coordinate*w.z;
    h.material = int(a.position.w);
    h.id = a.normal.w;
    h.variance = 0.;
    h.footprint = MapCone(vec2(0),vec4(0),vec4(0),vec3(0));
    if ((s.options&7u)!=0u) surfaceDetail(h,a,b,c,direction);
    return h;
}

float rayOffset(vec3 p) {
    return max(0.00015,max(abs(p.x),max(abs(p.y),abs(p.z)))*0.000002);
}

/** Stable specular distance follows the perfect reflection of the center ray. */
float reflectionDistance(Contact h, vec3 d) {
    vec3 ng = dot(d,h.geometric)<0.0 ? h.geometric : -h.geometric;
    vec3 r = reflect(d,h.n);
    if (dot(r,ng)<=0.0) r = reflect(d,ng);
    queryRay(h.p+ng*rayOffset(h.p),r,0.0001,FAR,false);
    return max(0.0,hit.x);
}
