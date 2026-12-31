#include "intersection.glsl"
#include "dome.glsl"
#include "irradiance.glsl"
#include "camera.glsl"
#include "volume.glsl"
#include "lighting.glsl"
#include "specular.glsl"
#include "mixture.glsl"
#include "statistics.glsl"
#include "primary.glsl"

float afterLayer(float t) { return t+max(1e-5,t*1e-6); }

vec3 shadePath(vec3 origin, vec3 dir, out float coverage) {
    coverage = 0.0;
    vec3 radiance = vec3(0.0);
    vec3 throughput = vec3(1.0);
    vec3 sigma = vec3(0.0);
    float mirror = 0.0;
    /** A diffuse bounce loses directional resolution. Regularize subsequent
     * GGX evaluations so tiny caustics do not dominate a single sample. */
    float minRoughness = 0.0;
    bool liveGlass = (s.options&32u)!=0u;
    uint limit = liveGlass ? 8u : s.bounces;
    for (uint depth=0; depth<=limit; ++depth) {
        float near = depth==0 ? s.camera.lens.z : 0.0001;
        float far = depth==0 ? s.camera.lens.w : FAR;
        if (depth>0u) {
            queryRay(origin,dir,near,far,false);
            if ((s.options&4u)!=0u) {
                rng=sequence+(4096u+depth*16u)*stepKey;
                for (uint k=0u;k<16u;++k) {
                    if (random01()<opacity(hit)) break;
                    float lo=afterLayer(hit.x);
                    if (lo>=far) { hit.x=-1.0; break; }
                    queryRay(origin,dir,lo,far,false);
                }
            }
        }
        if (s.volumeCount>0u) {
            vec3 source;
            float trans = medium(origin,dir,near,hit.x<0.0 ? far : hit.x,false,source);
            if (depth==0u && (s.options&FILM_PARTICLE_BIAS)!=0u)
                coverage = max(1.0-trans,max(max(source.r,source.g),source.b));
            radiance += throughput*source;
            throughput *= trans;
        }
        if (hit.x<0.0) {
            radiance += throughput*(depth==1u && mirror>0.0 ? domeSky(dir,mirror) : sky(dir));
            break;
        }
        Contact h = contact(origin,dir);
        bool entering = dot(h.geometric,dir) < 0.0;
        vec3 ng = entering ? h.geometric : -h.geometric;
        vec3 n = entering ? h.n : -h.n;
        if (dot(n,dir)>=-0.00001) n = ng;
        Material m = sampleMaterial(h.material,h.coordinate,h.footprint,h.variance);
        m.emission.w = max(m.emission.w,minRoughness);
        vec3 color = surfaceColor(m,h.p,n,h.coordinate.xyz);
        float metal = m.color.w;
        float rough = m.emission.w;
        float transmission = m.surface.x;
        if (depth==0u && !entering && transmission>0.0) sigma=m.absorption.rgb;
        if (any(greaterThan(sigma,vec3(0.0)))) throughput*=exp(-sigma*hit.x);
        float ior = m.surface.y;
        float ref = (ior-1.0)/(ior+1.0);
        vec3 f0 = mix(vec3(ref*ref),color,metal);
        vec3 f = fresnel(f0,-dot(n,dir));
        float epsilon = rayOffset(h.p);
        origin = h.p + epsilon*ng;
        rng = sequence+(8u+depth*72u)*stepKey;
        radiance += throughput*(m.emission.rgb + directLight(origin,n,-dir,m,color,f0));
        if ((s.dome.y>0u || s.bakedLayout.y>0u) && s.bounces==0u) {
            vec3 sky=s.dome.y>0u ? domeIrradiance(n) : vec3(0.0);
            vec4 gi=probeLight(h.p,n);
            vec3 diffuse=(s.options&8u)!=0u ? vec3(0.0) :
                mix(sky,gi.rgb,gi.w)*color*(1.0-f)*(1.0-metal)*(1.0-transmission);
            vec3 spec=s.dome.y>0u ? domeSky(reflect(dir,n),rough)*f*(1.0-0.48*rough) : vec3(0.0);
            radiance+=throughput*(diffuse+spec)*occlusion(h.material,m.maps[4],h.coordinate,h.footprint);
        }
        if (depth==limit) break;
        if (liveGlass) {
            if (depth==0u && transmission==0.0 && rough<0.345 &&
                liveMirror(h,m,dir,n,ng,f,throughput,radiance,mirror)) continue;
            if (transmission<=0.0 || metal>=1.0) break;
            float loss=ior==1.0 ? 0.0 : fresnel(vec3(ref*ref),-dot(n,dir)).x;
            throughput*=(1.0-metal)*transmission*(1.0-loss);
            dir=bend(dir,n,ng,entering ? 1.0/ior : ior);
            if (dot(dir,ng)<0.0) {
                origin=h.p-epsilon*ng;
                sigma=entering ? m.absorption.rgb : vec3(0.0);
                if (entering) throughput*=color;
            }
            if (max(throughput.r,max(throughput.g,throughput.b))<0.001) break;
            continue;
        }
        throughput *= occlusion(h.material,m.maps[4],h.coordinate,h.footprint);
        float chance = clamp(max(f.x,max(f.y,f.z)),0.05,0.95);
        rng = sequence+(4u+depth*72u)*stepKey;
        float pick = random01();
        if ((s.options&16u)!=0u && transmission==0.0 && rough>=0.08) {
            vec3 weight;
            dir=scatterLobes(dir,n,ng,color,f0,metal,rough,pick,chance,weight);
            throughput*=weight;
            minRoughness=pick<chance ? max(minRoughness,rough*0.5) : 0.55;
        } else if (pick<chance) {
            minRoughness = max(minRoughness,rough*0.5);
            vec3 weight;
            dir = specular(dir,n,rough,f0,weight);
            if (dot(dir,ng)<=0.0) break;
            throughput *= weight/chance;
        } else {
            throughput *= (1.0-f)*(1.0-metal)/(1.0-chance);
            if (random01()<transmission) {
                dir = bend(dir,n,ng,entering ? 1.0/ior : ior);
                if (dot(dir,ng)<0.0) {
                    origin = h.p-epsilon*ng;
                    sigma = entering ? m.absorption.rgb : vec3(0.0);
                    if (entering) throughput *= color;
                }
            } else {
                minRoughness = 0.55;
                if (s.dome.y>0u) {
                    float weight;
                    dir=sampleDome(n,weight);
                    if (weight<=0.0 || dot(dir,ng)<=0.0) break;
                    throughput*=weight;
                } else {
                    dir = cosineSample(n);
                    if (dot(dir,ng)<=0.0) dir = reflect(dir,ng);
                }
                throughput *= color;
            }
        }
        if (max(throughput.r,max(throughput.g,throughput.b))<0.0001) break;
    }
    return min(radiance,vec3(64.0));
}

vec3 path(vec2 pixel,uint rotation,uint index,bool reuse,inout float bias) {
    vec3 origin,dir;
    cameraRay(pixel,true,rotation,index,origin,dir);
    float lo=s.camera.lens.z;
    vec3 rgb=vec3(0.0);
    float remain=1.0;
    for (uint i=0u;i<=16u;++i) {
        if (i!=0u || !reuse) {
            if (lo<s.camera.lens.w) queryRay(origin,dir,lo,s.camera.lens.w,false);
            else hit.x=-1.0;
        }
        float a=i==16u ? 1.0 : opacity(hit);
        lo=afterLayer(hit.x);
        float coverage;
        rgb+=shadePath(origin,dir,coverage)*(a*remain);
        if ((s.options&FILM_PARTICLE_BIAS)!=0u)
            bias=max(bias,coverage*(a*remain));
        remain*=1.0-a;
        if (remain<0.0001) break;
    }
    return rgb;
}

#include "film.glsl"
