vec3 curtain(vec3 p,vec3 n,vec3 tint,float level) {
    float height=max(0.0,level-p.y);
    float age=sqrt(height*0.20387)-time;
    float x=p.x+0.015*sin(height*3.2-8.4*time);
    float body=noise2d(vec2(x*7.5,age*3.3));
    float band=noise2d(vec2(x*2.72+body*0.24,age*3.1));
    float spray=noise2d(vec2(x*53.0,age*6.7));
    float aeration=smoothstep(0.14,0.95,0.21*body+0.14*spray+0.64*band+0.072*height);
    float light=0.54+0.37*abs(dot(n,sun))+0.16*spray;
    vec3 pale=mix(vec3(0.45,0.76,0.78),vec3(0.93,0.99,1.0),0.3*body+0.7*spray);
    return mix(sqrt(tint),pale,sat(0.51*aeration+0.29*spray+0.2*body))*light;
}
vec2 ring(vec2 p) {
    vec2 cell=floor(p);
    vec2 d=fract(p)-0.33-0.34*vec2(hash(cell),hash(cell+37.0));
    float age=fract(time*2.65+hash(cell+18.0));
    float r=length(d);
    float t=r-0.32*age;
    float amplitude=sin(t*96.0)*exp(-470.0*t*t)*(1.0-age);
    return d*(0.24*amplitude/(r+0.001));
}
// Short capillary waves ride the Bid mesh. Use screen-space derivatives to
// fade high frequencies as the surface recedes.
vec3 liquid(vec3 p,vec3 normal,vec3 toEye,int object,float shadow) {
    int row=int(f[12].z)+object-1;
    vec4 state=texelFetch(paints,ivec2(0,row),0);
    vec4 tint=texelFetch(paints,ivec2(1,row),0);
    vec3 attenuation=texelFetch(paints,ivec2(2,row),0).rgb;
    if(state.x==3.0) return dayFactor*curtain(p,normal,tint.rgb,state.y);
    vec2 uv=p.xz-vec2(0.0,time*state.z);
    float footprint=max(length(dFdx(uv)),length(dFdy(uv)));
    float strength=sat(0.12+0.07*wind);
    float t=time*1.7;
    vec2 wave=uv;
    float du=noise2d(wave*vec2(1.27,0.95)+t*vec2(0.21,-0.31))-0.5;
    float dv=noise2d(wave.yx*vec2(1.66,1.54)+t*vec2(0.14,0.19))-0.5;
    wave+=vec2(0.43*du+0.16*dv,0.37*dv-0.11*du);
    float a=sin(dot(wave,vec2(2.32,3.82))+t);
    float b=sin(dot(wave,vec2(-7.13,8.96))-t*1.58);
    float c=sin(dot(wave,vec2(15.1,18.5))+t*2.9);
    float d=sin(dot(wave,vec2(37.0,-26.2))+t*3.1);
    vec2 slope=vec2(0.038,0.054)*a*(1.0-smoothstep(0.15,0.9,footprint));
    slope+=vec2(-0.04,0.047)*b*(1.0-smoothstep(0.04,0.29,footprint));
    slope+=(vec2(0.023,0.03)*c+vec2(0.018,-0.011)*d)*(1.0-smoothstep(0.01,0.1,footprint));
    float air=0.0;
    for(int i=0;i<wakeCount;++i) {
        vec4 origin=f[16+2*i],heading=f[17+2*i];
        if(int(heading.z)!=object) continue;
        vec2 x=(p.xz-origin.xy)*origin.z;
        float u=0.47-dot(x,heading.xy);
        float v=dot(x,vec2(-heading.y,heading.x));
        float q=abs(v)-0.353553*u;
        float gain=origin.w*smoothstep(0.0,0.32,u)*(1.0-smoothstep(1.25,4.8,u));
        float trail=exp(-v*v*16.0)*smoothstep(0.7,1.05,u);
        float wave=cos(34.0*q+2.1*sin(4.2*u-2.7*time)-3.0*time);
        slope+=gain*(vec2(-heading.y,heading.x)*0.16*sign(v)*wave*exp(-54.0*q*q)
            +heading.xy*0.1*trail*sin(19.0*u+4.3*time));
        air+=gain*(0.82*exp(-q*q*174.0)+0.81*trail);
    }
    if(climate==4 || climate==5)
        slope+=ring(p.xz*1.85)*(1.0-smoothstep(0.01,0.065,footprint));
    if(dot(normal,toEye)<0.0) normal=-normal;
    vec3 norm=normalize(normal+vec3(slope.x,0.0,slope.y)*strength);
    if(dot(norm,toEye)<0.001) norm=normal;
    float facing=sat(dot(norm,toEye));
    float fresnel=0.035+0.965*pow(1.0-facing,5.0);
    vec3 reflection=reflect(-toEye,norm);
    vec3 mirror=hasDome()?domeDisplay(reflection,0.12):atmosphere(reflection,false);
    float crest=p.y-state.y;
    vec3 deep=sqrt(tint.rgb)*mix(vec3(0.22,0.42,0.57),vec3(0.76,1.44,1.47),
        sat(0.5+crest*0.51+norm.x*0.83));
    if(effects>0) {
        vec3 origin=oriented(p-eye);
        vec4 hit=reflected(origin,oriented(reflection));
        mirror=mix(mirror,hit.rgb,hit.a);
        float edge=transmission(origin,oriented(refract(-toEye,norm,0.75019)),attenuation,deep);
        air=max(air,edge*0.49);
    }
    float glint=1.0/(1.0+720.0*(1.0-sat(dot(reflection,sun))));
    vec3 base=mix(deep*dayFactor,mirror,fresnel);
    base+=sunTint()*(0.85*glint+5.0*glint*glint)*shadow*(1.0-clouds);
    base*=mix(0.44,1.0,shadow)*(1.0-0.43*clouds+0.71*flash);
    float foam=air;
    if(state.x==1.0) foam=max(foam,smoothstep(0.28,0.74,crest));
    else {
        float delta=(p.z-tint.w)*0.73;
        foam=max(foam,exp(-delta*delta-0.17*p.x*p.x));
    }
    float bubbles=noise2d(uv*5.7)+0.43*noise2d(uv*21.5-time*0.39);
    float amount=state.w*smoothstep(0.64,1.08,bubbles+foam*0.32)*smoothstep(0.03,0.65,foam);
    return mix(base,dayFactor*vec3(0.85,0.974,1.0),amount*(1.0-smoothstep(0.08,0.43,footprint)));
}
