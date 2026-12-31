/** Three edge-aware wavelet passes. The first writes a compact linear RGB9E5
 * image into the future PNG plane. Pass 2 reads that plane and reuses film.
 * Pass 4 develops to sRGB. Guide planes stay immutable across all passes. */
fn encodeRadiance(rgb:vec3f) -> u32 {
    let c=clamp(rgb,vec3f(0),vec3f(65408));
    let e=clamp(floor(log2(max(1e-8,top(c))))+1.,-15.,16.);
    let v=min(vec3u(c*exp2(9.-e)+.5),vec3u(511));
    return v.x|(v.y<<9u)|(v.z<<18u)|(u32(e+15.)<<27u);
}
fn linearSample(index:u32,step:u32) -> vec3f {
    if (step==2u) {
        let v=outputPixels[PHOTO_BASE+index];
        let c=(vec3u(v)>>vec3u(0,9,18))&vec3u(511);
        return vec3f(c)*exp2(f32(v>>27u)-24.);
    }
    return film[index].xyz;
}

struct Guide {
    z:f32,
    normal:vec3f,
    base:vec3f,
    error:f32,
    gloss:f32,
    blur:f32,
    edge:bool,
}
fn guidePixel(n:u32,index:u32,lens:vec2f) -> Guide {
    let z=bitcast<f32>(outputPixels[PHOTO_BASE+n+index]);
    let tag=outputPixels[PHOTO_BASE+2u*n+index];
    let normal=unpack4x8snorm(tag&0x7fffffffu);
    let color=unpack4x8unorm(outputPixels[PHOTO_BASE+3u*n+index]);
    let inverse=select(0.,1./max(.00001,z),z>0.);
    let blur=saturate((abs(inverse-lens.y)*lens.x-.7)/2.25);
    let shine=saturate((.55-normal.w)*2.)*(1.-blur);
    return Guide(z,normal.xyz,color.xyz,color.w,shine,blur,(tag>>31u)>0u);
}

fn modulation(h:Guide) -> vec3f {
    return mix(vec3f(1),h.base,.82*(1.-h.blur)*(1.-h.gloss));
}
fn spread(y:f32,error:f32,shine:f32,prior:f32) -> f32 {
    let noise=max(0.,error-.24*shine)*(1.5-.9*shine);
    return (y+.035)*(prior+noise);
}

const waveletKernel=array<f32,3>(1.,.6666667,.16666667);
fn wavelet(xy:vec2u,size:vec2u,step:u32) -> vec3f {
    let n=size.x*size.y;
    let index=xy.y*size.x+xy.x;
    let color=linearSample(index,step);
    let radius=bitcast<f32>(outputPixels[6]);
    let focus=bitcast<f32>(outputPixels[5]);
    var lens=f[14].xy;
    lens.x*=f32(size.y)/f[3].w;
    if (radius>=0.) { lens.x=radius*photoFocal(); }
    if (focus>0.) { lens.y=1./focus; }
    if (f[0].w>0.) { lens.x=0.; }
    let h=guidePixel(n,index,lens);
    if ((h.z<=0. && h.blur==0.) || (h.edge && step>1u)) { return color; }
    let st=f32(step);
    let base=modulation(h);
    let center=color/base;
    let y=luma(center);
    let count=f32(outputPixels[0]+1u);
    let prior=(.055+.48/sqrt(count))*(1.-.55*h.gloss);
    let dev=spread(y,h.error,h.gloss,prior);
    let span=.001+select(h.z,1.,f[0].w>0.)*(.004+3.*st/photoFocal());
    let risk=saturate((h.error-.1-.18*h.gloss)*(2.-.3*h.gloss));
    let frequency=select(select(5.8,2.4,step==2u),1.,step==1u);
    let anchor=1.-.85*risk;
    var total=anchor;
    var sum=vec3f(0);
    var best=0.;
    var second=0.;
    var close=0u;
    var edge=false;
    for (var dy = -2;dy<=2;dy++) {
        for (var dx = -2;dx<=2;dx++) {
            let p=vec2u(vec2i(xy)+vec2i(dx,dy)*i32(step));
            if (any(p>=size) || all(p==xy)) { continue; }
            let id=p.y*size.x+p.x;
            let q=guidePixel(n,id,lens);
            if (q.edge && step>1u) { edge=true; continue; }
            let soft=min(h.blur,q.blur);
            let dz=(q.z-h.z)/span;
            let dn=h.normal-q.normal;
            let albedo=h.base-q.base;
            let contrast=dot(albedo,albedo);
            let penalty=sqr(dz)+dot(dn,dn)*(4.5+1.5*st)+contrast*8.;
            let adjacent=abs(dx)<=1 && abs(dy)<=1;
            if (soft==0. && ((q.z==0.)!=(h.z==0.) || penalty>9.)) {
                if (adjacent) { edge=true; }
                continue;
            }
            let sample=linearSample(id,step)/modulation(q);
            let light=luma(sample);
            if (adjacent && (soft>.5 || penalty<3.)) {
                second=max(second,min(best,light));
                best=max(best,light);
                close++;
            }
            let other=spread(light,q.error,h.gloss,prior);
            let diff=(light-y)*frequency/(dev+other);
            let shape=mix(exp(-penalty),1./sqr(st),soft);
            let k=waveletKernel[abs(dx)]*waveletKernel[abs(dy)];
            var w=k*shape*exp(-sqr(diff));
            /** A rare bright sample should not reappear as a ring when
             * neighboring pixels read the unconditioned first-pass film. */
            if (step==1u && light>y) {
                let hot=max(0.,(light-y*3.5-.055)/(y+.026));
                w/=1.+sqr(hot)*smoothstep(.55,.92,q.error);
            }
            sum+=sample*w;
            total+=w;
        }
    }
    var scale=1.;
    if (step==1u && close>=4u && (count==1. || h.error>.48)) {
        let limit=select(best,second,close>=6u)*(1.45+h.gloss)+.018;
        scale=min(1.,limit/max(.000001,y));
    }
    let extra=select(0.,1.2*(1.-h.blur),edge || h.edge);
    return base*((sum+center*(anchor+extra)*scale)/(total+extra));
}

@compute @workgroup_size(8,8)
fn condition(@builtin(global_invocation_id) id:vec3u) {
    let size=photoSize();
    let xy=stripPixel(id.xy);
    if (any(xy>=size)) { return; }
    outputPixels[PHOTO_BASE+xy.y*size.x+xy.x]=encodeRadiance(wavelet(xy,size,1u));
}

@compute @workgroup_size(8,8)
fn refine(@builtin(global_invocation_id) id:vec3u) {
    let size=photoSize();
    let xy=stripPixel(id.xy);
    if (any(xy>=size)) { return; }
    film[xy.y*size.x+xy.x]=vec4f(wavelet(xy,size,2u),0);
}

@compute @workgroup_size(8,8)
fn develop(@builtin(global_invocation_id) id:vec3u) {
    let size=photoSize();
    let finalPass=outputPixels[0]+1u==outputPixels[1];
    let xy=select(id.xy,stripPixel(id.xy),finalPass);
    if (any(xy>=size)) { return; }
    let index=xy.y*size.x+xy.x;
    /** Intermediate previews keep the unmodified sample history. */
    var c=film[index].xyz;
    if (finalPass || size.x*size.y<=921600u) {
        c=wavelet(xy,size,select(1u,4u,finalPass));
    }
    c*=bitcast<f32>(outputPixels[4]);
    let ndc=(2.*vec2f(xy)+1.)/vec2f(size)-1.;
    if (f[161].w>0.) { c=curveAt(c,ndc); }
    outputPixels[PHOTO_BASE+index]=pack4x8unorm(vec4f(filmic(c),1));
}
