/** Photography borrows the six immutable scene inputs of a completed frame.
 * Binding 6 is a private linear RGB mean and the luminance M2. Binding 7 has
 * ten words of settings followed by N RGBA8, depth, normal and base values.
 * The photo lattice is the output size, independent of the adaptive live grid. */
const PHOTO_BASE=10u;
fn photoSize() -> vec2u { return vec2u(outputPixels[8],outputPixels[9]); }
fn photoFocal() -> f32 { return f[1].w*(f32(outputPixels[9])/f[3].w); }
fn stripPixel(id:vec2u) -> vec2u {
    let y=select(outputPixels[2]+id.y,outputPixels[9],id.y>=outputPixels[3]);
    return vec2u(id.x,y);
}

struct Sequence {
    seed:u32,
    index:u32,
}

/** A separate permutation for every lens, lamp and BSDF dimension.
 * Power-of-two counts cover all 1D strata and each rectangle in a 2D
 * projection once. Arbitrary desktop sample counts use independent jitter. */
fn permutation(i:u32,mask:u32,salt:u32) -> u32 {
    var k=(i*(salt|1u)+(salt>>16u))&mask;
    k^=k>>3u;
    k=(k*((salt>>8u)|1u)+(salt>>24u))&mask;
    k^=k>>1u;
    return k;
}
fn jitter(k:u32) -> f32 {
    return f32(hash(k)>>8u)*(1./16777216.);
}
fn randomAxis(s:Sequence,dim:u32) -> f32 {
    let mask=outputPixels[1]-1u;
    let seed=hash(s.seed+dim*0x9e3779b9u);
    let noise=jitter(seed+0x3c6ef372u*s.index);
    if ((mask&(mask+1u))!=0u) { return noise; }
    let cell=permutation(s.index,mask,seed);
    return min(.99999994,(f32(cell)+noise)/f32(mask+1u));
}
fn samplePair(s:Sequence,dim:u32) -> vec2f {
    let count=outputPixels[1];
    let mask=count-1u;
    let seed=hash(s.seed+dim*0x9e3779b9u);
    let at=seed+0x3c6ef372u*s.index;
    let noise=vec2f(jitter(at+23u),jitter(at+47u));
    if ((mask&count)!=0u) { return noise; }
    let u=1u<<(firstLeadingBit(count)/2u);
    let v=count/u;
    let cell=permutation(s.index,mask,seed);
    let x=cell%u;
    let y=cell/u;
    let dx=(y+hash(seed+x+59u))%v;
    let dy=(x+hash(seed+y+79u))%u;
    return min(vec2f(.99999994),(vec2f(vec2u(x*v+dx,y*u+dy))+noise)/f32(count));
}

fn sampleDisk(s:Sequence,dim:u32) -> vec3f {
    let sample=samplePair(s,dim);
    let angle=2.*PI*sample.y;
    return vec3f(sqrt(sample.x)*vec2f(cos(angle),sin(angle)),sqrt(1.-sample.x));
}
fn basisX(n:vec3f) -> vec3f {
    let axis=select(vec3f(0,1,0),vec3f(1,0,0),abs(n.y)>=.99);
    return safe(cross(axis,n));
}
fn orient(n:vec3f,p:vec3f) -> vec3f {
    let x=basisX(n);
    return x*p.x+cross(n,x)*p.y+n*p.z;
}

fn apertureRay(pixelId:vec2u,s:Sequence) -> Ray {
    let jitter=select(samplePair(s,0u),vec2f(.5),outputPixels[1]==1u);
    let d=(vec2f(pixelId)+jitter-.5*vec2f(photoSize()))*vec2f(1,-1)/photoFocal();
    let shift=d.x*f[2].xyz+d.y*f[3].xyz;
    let forward=f[1].xyz;
    if (f[0].w>0.) { return Ray(f[0].xyz+shift,forward,.04,1e9); }
    let z=bitcast<f32>(outputPixels[5]);
    let radius=bitcast<f32>(outputPixels[6]);
    let aperture=select(radius,f[14].x/f[1].w,radius<0.);
    var lens=vec3f(0);
    var focus=f[14].y;
    if (z>0.) { focus=1./z; }
    if (aperture>0. && focus>0.) {
        let xy=sampleDisk(s,2u).xy*aperture;
        lens=f[2].xyz*xy.x+f[3].xyz*xy.y;
    }
    let dir=safe(forward+shift-lens*focus);
    return Ray(f[0].xyz+lens,dir,.04/max(1e-6,dot(dir,forward)),1e9);
}

/** Sample visible GGX microfacet normals in the stretched view frame. */
fn glossyNormal(h:Surface,eye:vec3f,disk:vec2f) -> vec3f {
    let n=h.normal;
    let a=sqr(h.rough);
    let v=safe(eye*a+n*((1.-a)*max(.0001,dot(eye,n))));
    let side=cross(n,v);
    let x=select(safe(side),basisX(n),dot(side,side)<1e-10);
    let t=.5*(1.+dot(n,v));
    let y=mix(sqrt(saturate(1.-sqr(disk.x))),disk.y,t);
    let m=x*disk.x+cross(v,x)*y+v*sqrt(saturate(1.-sqr(disk.x)-sqr(y)));
    return safe(a*m+n*((1.-a)*saturate(dot(n,m))));
}

fn photoSky(dir:vec3f,rough:f32) -> vec3f {
    if (f[162].z>0.) { return panorama(dir,rough); }
    let c=sky(dir);
    return c*c;
}

/** Sample the source before evaluating the BSDF so a penumbra follows
 * both the size and orientation of the emitter, including off-screen lamps. */
fn photoLight(h:Surface,eye:vec3f,s:Sequence) -> vec3f {
    var sum=h.emission;
    let nv=max(.0001,dot(h.normal,eye));
    for (var i=0u;i<u32(f[8].z);i++) {
        let slot=32u+4u*i;
        let lamp=f[slot];
        let axis=f[slot+1u];
        let power=f[slot+2u];
        let cone=f[slot+3u];
        var dir = -axis.xyz;
        var far=1e9;
        var spread=power.w;
        var gain=1.-.72*f[7].w;
        if (lamp.w>0.) {
            var delta=lamp.xyz-h.pos;
            if (lamp.w==3.) {
                let sample=samplePair(s,slot)-.5;
                delta+=orient(axis.xyz,vec3f(sample*cone.xy,0));
            }
            let d2=dot(delta,delta);
            if (d2>=axis.w || d2<1e-6) { continue; }
            far=sqrt(d2);
            dir=delta/far;
            spread/=far;
            gain=1./max(.01,d2);
            let c = -dot(axis.xyz,dir);
            if (lamp.w==3.) { gain*=saturate(c); }
            if (lamp.w==2.) {
                let t=saturate((c-cone.y)/max(1e-6,cone.x-cone.y));
                gain*=t*t*(3.-2.*t);
            }
        }
        if (spread>0.) {
            dir=safe(orient(dir,vec3f(sampleDisk(s,slot+2u).xy*spread,1)));
        }
        let nl=dot(h.normal,dir);
        if (gain<=0. || nl<=0. || dot(h.geometric,dir)<=0.) { continue; }
        let shadow=Ray(offset(h),dir,.00002,far-.0002);
        var vis=transmittance(shadow);
        if (top(vis)<=0.) { continue; }
        if (f[185].w>0.) { vis*=photoMedium(shadow,true).w; }
        let halfDir=safe(dir+eye);
        let nh=saturate(dot(h.normal,halfDir));
        let a2=sqr(max(sqr(h.rough),clamp(.35*spread,.003,1.)));
        let b=1.+nh*nh*(a2-1.);
        let g=.5/max(.00001,nl*sqrt(sqr(nv)*(1.-a2)+a2)+nv*sqrt(sqr(nl)*(1.-a2)+a2));
        let spec=fresnel(h,dot(eye,halfDir));
        let brdf=diffuse(h,spec)+spec*(g*a2/(b*b));
        sum+=vis*power.xyz*(gain*nl/PI)*brdf;
    }
    return sum;
}
