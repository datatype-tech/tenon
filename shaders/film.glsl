/** NGX accepts a binary current-color hint for fine particles. The volume
 * integral already clips to each visible layer. Ignore contributions smaller
 * than a single display code value in the linear input. */
void storeParticleBias(uint pos,float bias) {
    uint area=tile.size.x*tile.size.y;
    uint stride=(s.options&FILM_RR)!=0u ? 20u : 7u;
    uint moments=(s.options&64u)!=0u ? ((area+3u)&~3u) : 0u;
    variance[stride*area+moments+pos]=step(1.0/255.0,bias);
}

void tracePixel(uvec2 local) {
    uvec2 px = tile.offset+local;
    vec2 center = vec2(px)+0.5;
    uint id = px.y*s.width+px.x;
    Pixel result = Pixel(vec4(0),vec4(0),vec4(0),vec4(0));
    uint pos=local.y*tile.size.x+local.x;
    primaryHit(result,center,pos);
    uint count = s.samples*s.aa*s.aa;
    /** The center ray also carries the first color hit when both camera samples coincide. */
    bool aligned=s.jitter.z<0.0 || all(equal(s.jitter.xy,vec2(0)));
    bool reuse=count==1u && s.camera.lens.x<=0.0 && aligned;
    bool measure=(s.options&64u)!=0u;
    vec2 stats=vec2(0);
    uint rotation=hashBits(id+hashBits(s.seed+5131u*stepKey));
    float bias=0.0;
    vec3 sum = vec3(0);
    for (uint i=0; i<count; ++i) {
        sequence = hashBits(id+hashBits(s.seed+i*stepKey));
        rng = sequence;
        float jx = random01();
        vec2 jitter = vec2(jx,random01());
        if ((s.options&16u)!=0u) {
            uint key=rotation+(i%(s.aa*s.aa))*4u*stepKey;
            uint group=i/(s.aa*s.aa);
            jitter=vec2(rotated(key,group,12664746u),rotated(key+stepKey,group,9560334u));
        }
        vec2 cell = vec2(i%s.aa,(i/s.aa)%s.aa);
        vec2 pixel = count == 1 ? center : vec2(px) + (cell+jitter)/float(s.aa);
        vec3 radiance=path(pixel,rotation,i,reuse,bias);
        sum += radiance;
        if (measure && count>1u) observe(stats,radiance,i);
    }
    result.colorDepth.rgb = sum/float(count);
    /** Spatial filtering writes the same plane after tracing. */
    if ((s.options&(FILM_GUIDES|128u))==FILM_GUIDES)
        storeGuide(4u*pos,result.colorDepth.rgb);
    if ((s.options&(FILM_DEVICE|128u))!=FILM_DEVICE)
        pixels[pos] = result;
    if (measure) storeMoment(stats,pos,count);
    if ((s.options&FILM_PARTICLE_BIAS)!=0u) storeParticleBias(pos,bias);
}
