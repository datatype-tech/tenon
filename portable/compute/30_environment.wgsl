fn rotated(d:vec3f) -> vec3f {
    let a=f[163].xy;
    return vec3f(a.x*d.x+a.y*d.z,d.y,a.x*d.z-a.y*d.x);
}
fn rgbe(i:u32,adjust:f32) -> vec3f {
    let v=round(unpack4x8unorm(atlas[i])*255.0);
    return select((v.xyz+adjust)*exp2(v.w-136.0),vec3f(0.0),v.w<0.5);
}
fn skyTexel(level:vec3u,p:vec2i) -> vec3f {
    let x=edge(p.x,level.y,0u);
    return rgbe(level.x+x+level.y*edge(p.y,level.z,1u),0.5);
}
fn skyLevel(t:vec3u,q:vec2f) -> vec3f {
    let p=q*vec2f(t.yz)-0.5;
    let i=vec2i(floor(p));
    let a=fract(p);
    return mix(mix(skyTexel(t,i),skyTexel(t,i+vec2i(1,0)),a.x),
               mix(skyTexel(t,i+vec2i(0,1)),skyTexel(t,i+vec2i(1)),a.x),a.y);
}
fn skyNext(t:vec3u) -> vec3u { return vec3u(t.x+t.y*t.z,(t.yz+1u)/2u); }
fn panorama(ray:vec3f,rough:f32) -> vec3f {
    let p=rotated(ray);
    let u=select(atan2(p.x,-p.z)*0.159154943+0.5,0.5,p.x==0.0 && p.z==0.0);
    let q=vec2f(fract(u),acos(clamp(p.y,-1.0,1.0))*0.318309886);
    let m=vec4u(f[162]);
    var t=vec3u(m.x+m.y*2048u,m.zw);
    let lod=min(f[163].w,log2(1.0+0.22*f[162].z*rough*rough));
    for (var k=0u;k<u32(lod);k++) { t=skyNext(t); }
    var c=skyLevel(t,q);
    if (fract(lod)>0.0) { c=mix(c,skyLevel(skyNext(t),q),fract(lod)); }
    return c*f[163].z;
}
fn diffuseSky(n:vec3f) -> vec3f {
    let p=rotated(n);
    var c=f[164].xyz+f[165].xyz*p.x+f[166].xyz*p.y+f[167].xyz*p.z;
    c+=f[168].xyz*p.x*p.y+f[169].xyz*p.y*p.z+f[170].xyz*(3.0*p.y*p.y-1.0);
    c+=f[171].xyz*p.x*p.z+f[172].xyz*(p.x*p.x-p.z*p.z);
    return max(c,vec3f(0))*f[163].z;
}
fn hash(k:u32) -> u32 {
    var x=(k^(k>>16u))*0x7feb352du;
    x=(x^(x>>15u))*0x846ca68bu;
    return x^(x>>16u);
}
fn grid(p:vec2i) -> f32 { return f32(hash(u32(p.x)*137u+u32(p.y)*7169u)&65535u)/65535.0; }
fn noise(v:vec2f) -> f32 {
    let k=vec2i(floor(v));
    let t=fract(v);
    let q=t*t*(3.0-2.0*t);
    return mix(mix(grid(k),grid(k+vec2i(1,0)),q.x),mix(grid(k+vec2i(0,1)),grid(k+1),q.x),q.y);
}
fn sky(d:vec3f) -> vec3f {
    let mode=u32(f[4].w);
    if (mode==0u && f[162].z>0.0) { return tone(panorama(d,0.0)); }
    let lift=sqrt(saturate(d.y));
    var c=mix(f[5].xyz,f[4].xyz,saturate(lift*1.35));
    if (mode==0u) { return mix(c,f[6].xyz,saturate(-d.y*3.0)); }
    if (mode==8u) { return c+vec3f(0.69,0.84,0.84)*saturate((noise(d.xy*800.)-0.93)*14.)*lift; }
    let stars=f[15].w;
    var tint=select(vec3f(0.83,0.89,1),vec3f(1,0.675,0.325),mode==2u);
    if (stars>=0.0) { tint=f[15].xyz; }
    let glare=1.0-saturate(dot(d,f[7].xyz));
    let cloud=f[7].w;
    let glow=(0.27/(1+glare*14)+0.65/(1+glare*450)+1.65/(1+glare*1800))*(1-cloud);
    c+=tint*glow;
    if (d.y>0.01) {
        c+=vec3f(0.635,0.8,1)*max(stars,0)*lift*saturate((noise(d.xz*184./(1.+d.y))-0.91)*13.);
        let p=d.xz*vec2f(2.8,4)/(0.18+d.y)+vec2f(f[8].x*f[8].y*0.009,0);
        let v=0.64*noise(p)+0.25*noise(p*2.7)+0.11*noise(p*6.0);
        let a=saturate((v-0.51+0.28*cloud)*4)*saturate(lift*3);
        let lit=mix(f[5].xyz,f[4].xyz,0.25)*(1.32-0.65*v)+tint*glow*0.7*(1.0-cloud);
        c=mix(c,lit,a*0.84);
    }
    let source=select(vec3f(1.25,1.239,1.137),tint*2.8,stars>=0.);
    return c+source*saturate((0.00049-glare)*15000.)*(1.-cloud);
}

fn probeField(p:vec3f,n:vec3f) -> vec4f {
    let origin=f[173];
    let scale=f[174];
    let dims=vec3u(f[175].yzw);
    if (dims.x==0u || origin.w<=0.0) { return vec4f(0); }
    let q=(p-origin.xyz)*scale.xyz;
    let margin=bottom(min(q,vec3f(dims)-1.0-q));
    if (margin<=0.0) { return vec4f(0); }
    let cell=vec3u(floor(q));
    let part=fract(q);
    let lobes=vec3u(0,2,4)+vec3u(n<vec3f(0));
    let base=u32(f[175].x)+2048u*u32(scale.w);
    var sum=0.0;
    var lighting=vec3f(0);
    for (var i=0u;i<8u;i++) {
        let bit=vec3u(i&1u,(i>>1u)&1u,i>>2u);
        let w=mix(1.-part,part,vec3f(bit));
        let addr=cell+bit;
        let start=base+8u*(addr.x+dims.x*(addr.y+dims.y*addr.z));
        let d=vec3f(bit)-part;
        let reach=select(unpack4x8unorm(atlas[start+6u]).xyz,unpack4x8unorm(atlas[start+7u]).xyz,d>vec3f(0));
        let gap=abs(d)-reach*2.0;
        let cosine=dot(safe(d/scale.xyz),n);
        let weight=w.x*w.y*w.z*saturate(1.3-10.*top(gap))*sqr(saturate(0.55+0.7*cosine));
        if (weight>1e-7) {
            sum+=weight;
            lighting+=weight*(rgbe(start+lobes.x,0)*n.x*n.x+rgbe(start+lobes.y,0)*n.y*n.y+
                              rgbe(start+lobes.z,0)*n.z*n.z);
        }
    }
    let confidence=smoothstep(0.,1.,margin)*saturate(20.*sum)*origin.w;
    return vec4f(lighting/max(sum,1e-5),confidence);
}

fn probes(p:vec3f,n:vec3f,fallback:vec3f) -> vec3f {
    let field=probeField(p,n);
    return mix(fallback,field.xyz,field.w);
}
