/** The HDR plane precedes optional variance and the two or six guide planes. */
void storeGuide(uint offset, vec3 color) {
    variance[offset]=color.x;
    variance[offset+1]=color.y;
    variance[offset+2]=color.z;
    variance[offset+3]=1.0;
}

/** Use a stable center ray for AOVs. Match jittered HDR samples for NGX while excluding
 * the jitter itself from motion. Evaluate the same textured material as the integrator. */
void primaryHit(inout Pixel result, vec2 center, uint pos) {
    vec3 origin, dir;
    vec2 surface = s.jitter.z < 0.0 ? center+s.jitter.xy : center;
    cameraRay(surface,false,0u,0u,origin,dir);
    queryRay(origin,dir,s.camera.lens.z,s.camera.lens.w,false);
    vec3 diffuse=vec3(0.0), specular=vec3(0.0);
    if (hit.x>=0.0) {
        Contact h = contact(origin,dir);
        Material m = sampleMaterial(h.material,h.coordinate,h.footprint,h.variance);
        result.colorDepth.w = dot(h.p-s.camera.origin.xyz,s.camera.forward.xyz);
        result.normalRoughness = vec4(h.n,m.emission.w);
        result.albedoDistance.rgb = surfaceColor(m,h.p,h.n,h.coordinate.xyz);
        result.motionId = motion(h,surface);
        vec4 contactHit=hit;
        result.albedoDistance.w = reflectionDistance(h,dir);
        hit=contactHit;
        if ((s.options&FILM_RR)!=0u) {
            vec3 albedo = result.albedoDistance.rgb;
            float metal = m.color.w;
            float ref = (m.surface.y-1.0)/(m.surface.y+1.0);
            vec3 f0 = mix(vec3(ref*ref),albedo,metal);
            float angle = clamp(abs(dot(h.n,dir)),0.0,1.0);
            float grazing = pow(1.0-angle,5.0);
            specular = f0+(max(vec3(1.0-m.emission.w),f0)-f0)*grazing;
            diffuse = albedo*(1.0-metal)*(1.0-m.surface.x);
        }
    } else if (s.jitter.z<0.0) {
        result.motionId.xy=skyMotion(dir,surface);
    }
    if ((s.options&FILM_GUIDES)!=0u) {
        uint area = tile.size.x*tile.size.y;
        /** Vulkan copy offsets for RGBA32F must be multiples of a whole texel. */
        uint base = (s.options&64u)!=0u ? ((area+3u)&~3u) : 0u;
        base+=4u*area;
        if ((s.options&FILM_RR)!=0u) {
            storeGuide(base+4u*pos,diffuse);
            storeGuide(base+4u*(area+pos),specular);
            uint normalBase=base+8u*area+4u*pos;
            variance[normalBase]=result.normalRoughness.x;
            variance[normalBase+1u]=result.normalRoughness.y;
            variance[normalBase+2u]=result.normalRoughness.z;
            variance[normalBase+3u]=result.normalRoughness.w;
            variance[base+15u*area+pos]=result.albedoDistance.w;
            base+=12u*area;
        }
        uint velocity=base+2u*pos;
        variance[velocity]=result.motionId.x;
        variance[velocity+1u]=result.motionId.y;
        float z=result.colorDepth.w;
        float nearClip=s.camera.lens.z, farClip=s.camera.lens.w;
        float depth=z>0.0 ? (z-nearClip)/(farClip-nearClip) : 1.0;
        if (z>0.0 && s.camera.origin.w==0.0) depth*=farClip/z;
        variance[base+2u*area+pos]=clamp(depth,0.0,1.0);
    }
}
