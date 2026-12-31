/** Match the material sequence in shaders/surface.glsl. Hash all four
 * corners at once, without consuming a dimension of the path sampler. */
fn grainNoise(p:vec2f) -> f32 {
    let i=vec2i(clamp(floor(p),vec2f(-2147483648.),vec2f(2147483520.)));
    let n=u32(i.x)+u32(i.y)*4099u;
    var k=vec4u(n)+vec4u(0u,1u,4099u,4100u);
    k=k*747796405u+vec4u(2891336453u);
    k=(k+(k>>vec4u(16u)))*1597334677u+vec4u(3812015801u);
    k=(k+(k>>vec4u(15u)))*668265263u+vec4u(374761393u);
    let h=vec4f(k)*(1./4294967296.);
    let t=smoothstep(vec2f(0),vec2f(1),fract(p));
    let a=mix(h.xz,h.yw,t.x);
    return mix(a.x,a.y,t.y);
}

fn grainStrength(kind:u32,s:f32,p:vec3f,n:vec3f,coord:vec3f) -> f32 {
    if (kind==2u) {
        let q=coord*s;
        let r=length(q.yz+vec2f(.26,-.17));
        let grain=grainNoise(vec2f(q.x*.7,r*10.));
        let fine=grainNoise(vec2f(q.x*3.,r*67.));
        let ring=sin(r*99.+grain*7.+sin(q.x*2.));
        return .08+.43*grain+.23*fine+.21*ring;
    }
    if (kind>=4u) {
        let a=(p.x+.43*p.z)*s;
        let b=(p.y+.074*p.x-.21*p.z)*s;
        let base=grainNoise(vec2f(a*1.64,b*1.13));
        let detail=grainNoise(vec2f(a*6.1+base,b*9.44));
        let grain=grainNoise(vec2f(29.*a+detail,36.*b));
        let grit=grainNoise(vec2f(129.*a,132.*b));
        if (kind==5u) {
            return smoothstep(.22,.88,base*.34+detail*.33+grain*.19+grit*.25);
        }
        let h=fract(1.97*b+.64*base+.18*detail+.06*grain);
        let line=1.-smoothstep(0.,.11,min(h,1.-h));
        let wash=grainNoise(vec2f(4.8*a,.73*b+.2*detail));
        return saturate(.34*base+.24*detail+.24*grain+.18*grit+.25*wash-.15+
                        .36*line*smoothstep(.1,.74,detail));
    }
    let a=abs(n);
    let uv=select(select(p.xy,p.zy,a.x>a.z),p.xz,a.y>max(a.x,a.z))*s;
    if (kind==1u) {
        let seam=min(fract(uv),1.-fract(uv));
        return 1.-smoothstep(.002,.009,min(seam.x,seam.y))+.1*grainNoise(floor(uv)*1.3);
    }
    return .6*grainNoise(uv*8.)+.4*grainNoise(uv*110.);
}
