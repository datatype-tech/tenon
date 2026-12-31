/** The Bid builder emits one record per box, with an escape index instead of a stack. */
struct Node { vec3 lo; uint skip; vec3 hi; uint primitive; };
layout(std430, set=0, binding=0) readonly buffer Hierarchy { Node nodes[]; };

bool intersects(Node node, vec3 origin, vec3 inverseDir, float lo, float hi) {
    vec3 a=(node.lo-origin)*inverseDir;
    vec3 b=(node.hi-origin)*inverseDir;
    vec3 low=min(a,b), high=max(a,b);
    float t0=max(lo,max(low.x,max(low.y,low.z)));
    float t1=min(hi,min(high.x,min(high.y,high.z)));
    return t0<=t1;
}

vec3 projectVertex(vec3 p, ivec3 axes, vec3 shear) {
    vec3 v=vec3(p[axes.x],p[axes.y],p[axes.z]);
    return vec3(v.xy-shear.xy*v.z,v.z*shear.z);
}

/** Shared edges use the same two-dimensional edge functions on either triangle. */
bool triangle(uint id, vec3 origin, ivec3 axes, vec3 shear, float lo, float hi) {
    uint base=id*3u;
    vec3 a=projectVertex(vertices[base].position.xyz-origin,axes,shear);
    vec3 b=projectVertex(vertices[base+1].position.xyz-origin,axes,shear);
    vec3 c=projectVertex(vertices[base+2].position.xyz-origin,axes,shear);
    precise float x=c.x*b.y-c.y*b.x;
    precise float y=a.x*c.y-a.y*c.x;
    precise float z=b.x*a.y-b.y*a.x;
    if (min(x,min(y,z))<0.0 && max(x,max(y,z))>0.0) return false;
    float det=x+y+z;
    if (det==0.0) return false;
    float t=(a.z*x+b.z*y+c.z*z)/det;
    if (!(t>=lo && t<=hi)) return false;
    if (t==hi && hit.x>=0.0 && id>=uint(hit.w)) return false;
    if ((s.options&2u)!=0u && !covered(base,vec2(y,z)/det)) return false;
    hit=vec4(t,y/det,z/det,float(id));
    return true;
}

void queryRay(vec3 origin, vec3 dir, float lo, float hi, bool anyHit) {
    hit=vec4(-1.0,0.0,0.0,0.0);
    vec3 mag=abs(dir);
    int z=mag.x>mag.y ? 0 : 1;
    if (mag.z>mag[z]) z=2;
    int x=(z+1)%3, y=(z+2)%3;
    ivec3 axes=ivec3(x,y,z);
    vec3 shear=vec3(dir[x],dir[y],1.0)/dir[z];
    vec3 inv=mix(1.0/dir,vec3(1e30),lessThan(mag,vec3(1e-30)));
    uint end=nodes[0].skip;
    for (uint i=0u;i<end;) {
        Node node=nodes[i];
        if (!intersects(node,origin,inv,lo,hi)) { i=node.skip; continue; }
        i++;
        if (node.primitive!=0u && triangle(node.primitive-1u,origin,axes,shear,lo,hi)) {
            if (anyHit) break;
            hi=hit.x;
        }
    }
}
