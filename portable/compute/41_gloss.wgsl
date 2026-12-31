/** Match glossy_ray in gloss.c. Stretch the eye, sample a spherical cap,
 * then unstretch its half-vector to obtain a visible GGX normal. */
fn glossyRay(h:Surface,eye:vec3f,q:vec2u,tap:u32) -> vec3f {
    var jitter=(q.x*0xa46d41cdu+q.y*0x93fc5325u)*0x9e3779b9u;
    jitter=(jitter^(jitter>>21u))*0x7feb352du;
    let shift=select(0u,32768u,(tap&2u)!=0u)+select(0u,16384u,(tap&4u)!=0u);
    let u=(q.x*18309u+q.y*39263u+shift+(jitter>>21u))&65535u;
    let b=(q.x*28845u+q.y*19686u+shift/2u+(jitter&1023u))&65535u;
    let r2=(f32(u)+.5)/65536.;
    let angle=f32(b)*(2.*PI/65536.);
    let r=select(1.,-1.,(tap&1u)!=0u)*sqrt(r2);
    let disk=r*vec2f(cos(angle),sin(angle));
    let n=h.normal;
    let a=h.rough*h.rough;
    let v=safe(eye*a+n*((1.-a)*saturate(dot(n,eye))));
    let k=1.+saturate(dot(n,v));
    let width=sqrt(max(0.,k*(2.-k*r2)));
    let x=safe(cross(select(vec3f(1,0,0),vec3f(0,1,0),abs(n.y)<.99),n));
    let cap=x*(disk.x*width)+cross(n,x)*(disk.y*width)+n*(1.-k*r2);
    let sum=v+cap;
    let half=safe(sum*a+n*((1.-a)*max(0.,dot(sum,n))));
    return reflect(-eye,half);
}
