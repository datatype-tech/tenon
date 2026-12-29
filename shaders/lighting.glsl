vec3 visibility(vec3 p, vec3 dir, float limit) {
    if (s.transmissive==0u && (s.options&4u)==0u) {
        queryRay(p,dir,0.0001,limit,true);
        return vec3(hit.x<0.0 ? 1.0 : 0.0);
    }
    vec3 power = vec3(1);
    float entry = 0.0;
    float start = 0.0001;
    for (int i=0; i<24; ++i) {
        if (start>=limit) return power;
        queryRay(p,dir,start,limit,false);
        if (hit.x<0.0) return power;
        Contact h = contact(p,dir);
        Material m = sampleMaterial(h.material,h.coordinate,h.footprint,h.variance);
        float r = (m.surface.y-1.0)/(m.surface.y+1.0);
        float c = dot(dir,h.geometric);
        float loss = m.surface.y==1.0 ? 0.0 : fresnel(vec3(r*r),abs(c)).x;
        vec3 tint=c<0.0 ? surfaceColor(m,h.p,h.n,h.coordinate.xyz) : vec3(1.0);
        if (any(greaterThan(m.absorption.rgb,vec3(0)))) {
            if (c<0.0) entry=hit.x;
            else tint=exp(-m.absorption.rgb*(hit.x-entry));
        }
        vec3 glass=tint*((1.0-loss)*m.surface.x*(1.0-m.color.w));
        power *= mix(vec3(1.0),glass,opacity(hit));
        if (max(power.r,max(power.g,power.b))<0.0001) break;
        start = hit.x+rayOffset(h.p);
    }
    return vec3(0);
}

vec3 directLight(vec3 p, vec3 n, vec3 v, Material m, vec3 color, vec3 f0) {
    vec3 result = vec3(0.0);
    uint first = rng;
    for (uint i=0; i<s.lightCount; ++i) {
        rng = first+i*2u*stepKey;
        Light light = s.lights[i];
        vec3 l = -light.direction.xyz;
        float limit = FAR;
        vec3 energy = light.energy.rgb;
        float spread = light.direction.w;
        if (light.position.w != 0.0) {
            l = light.position.xyz-p;
            if (light.position.w==3.0) {
                float u = random01();
                vec2 a = (vec2(u,random01())-0.5)*light.cone.xy;
                l += localDirection(light.direction.xyz,a,0.0);
            }
            limit = length(l);
            if (limit<0.001 || limit>light.energy.w) continue;
            l /= limit;
            spread /= limit;
            energy /= max(0.01,limit*limit);
            if (light.position.w==3.0) energy *= max(0.0,-dot(light.direction.xyz,l));
            if (light.position.w == 2.0)
                energy *= smoothstep(light.cone.y, light.cone.x, -dot(light.direction.xyz,l));
        }
        if (spread>0.0) l = normalize(localDirection(l,disk()*spread,1.0));
        if (dot(n,l)<=0.0 || max(max(energy.x,energy.y),energy.z)<=0.0) continue;
        if (s.smokeCount>0u) {
            vec3 unused;
            energy *= medium(p,l,0.0001,limit,true,unused);
        }
        energy *= visibility(p,l,limit-0.0002);
        if (max(max(energy.x,energy.y),energy.z)>0.0) {
            float rough = max(m.emission.w,sqrt(min(1.0,0.35*spread)));
            result += energy*brdf(n,v,l,color,m.color.w,rough,m.surface.x,f0);
        }
    }
    return result;
}
