in vec3 n;
out vec4 result;
uniform sampler2D shadowMap;

// Quadratic B-spline weights are continuous as the receiver crosses a
// shadow texel. Predict receiver depth at each sample on the actual face
// plane. A fixed depth threshold alone leaves stripes on angled surfaces.
vec3 spline(float x) {
    return vec3(0.5*(0.5-x)*(0.5-x),0.75-x*x,0.5*(0.5+x)*(0.5+x));
}
float visibility(vec3 normal) {
    if(f[9].w<0.5) return 1.0;
    vec3 plane=cross(dFdx(world),dFdy(world));
    vec3 clip=lightProjection(world);
    if(any(greaterThan(abs(clip),vec3(1.0)))) return 1.0;
    vec3 uv=clip*0.5+0.5;
    vec2 size=vec2(textureSize(shadowMap,0));
    vec2 center=uv.xy*size;
    vec2 sub=fract(center)-0.5;
    vec3 wx=spline(sub.x),wy=spline(sub.y);
    float slope=dot(plane,sun);
    vec2 deriv=vec2(dot(plane,normalize(f[9].xyz)),dot(plane,normalize(f[10].xyz)));
    deriv*=sign(slope)/max(1e-18,max(abs(slope),0.023*length(plane)));
    float unitDepth=0.5*f[11].w*f[10].w;
    float bias=unitDepth*(0.16+0.46*(1.0-sat(dot(normal,sun))))+0.0000006;
    float occlusion=0.0;
    for(int x=-1;x<=1;++x) for(int y=-1;y<=1;++y) {
        vec2 delta=vec2(x,y)-sub;
        float blocker=texture(shadowMap,uv.xy+delta/size).r;
        float depth=uv.z+dot(deriv,delta)*unitDepth;
        occlusion+=wx[x+1]*wy[y+1]*step(blocker+bias,depth);
    }
    float edge=max(abs(clip.x),abs(clip.y));
    return 1.0-occlusion*(1.0-smoothstep(0.89,1.0,edge))*(1.0-clouds);
}

vec3 illuminate(vec3 normal,vec3 v,float visible) {
    vec4 base,emission;
    float ao;
    materialAtUV(normal,base,emission,ao);
    float rough=max(emission.w,0.07);
    float a2=rough*rough*rough*rough;
    vec3 diffuse=base.rgb*(1.0-base.a*0.68);
    float y=sat(normal.y*0.5+0.5);
    vec3 ambient=mix(vec3(0.078,0.078,0.098),vec3(0.31,0.36,0.47),y);
    vec3 light=ambient*dayFactor*dayFactor*base.rgb*mix(0.68,1.0,visible)*ao;
    vec3 f0=mix(vec3(0.045),base.rgb,base.w);
    vec4 gi=probeLight(world,normal);
    if(hasDome()) {
        vec3 F=mix(f0,vec3(1.0),pow(1.0-sat(dot(v,normal)),5.0));
        vec3 kd=(1.0-F)*base.rgb*(1.0-base.a);
        vec3 mirror=domeRadiance(reflect(-v,normal),rough);
        float shade=mix(0.72,1.0,visible);
        vec3 incoming=mix(domeDiffuse(normal)*shade,gi.rgb,gi.w);
        light=(kd*incoming+F*mirror*(1.0-0.48*rough)*shade)*ao;
        diffuse=kd;
    } else if(gi.w>0.0) {
        vec3 F=mix(f0,vec3(1.0),pow(1.0-sat(dot(v,normal)),5.0));
        light=mix(light,(1.0-F)*base.rgb*(1.0-base.a)*gi.rgb*ao,gi.w);
    }
    for(int i=0;i<lightCount;++i) {
        vec4 p=f[32+i*4],dir=f[33+i*4],energy=f[34+i*4];
        vec3 l=-dir.xyz;
        float gain=1.0-0.72*clouds;
        if(p.w>0.5) {
            vec3 delta=p.xyz-world;
            float d2=max(dot(delta,delta),0.00001);
            if(d2>=dir.w) continue;
            l=delta*inversesqrt(d2);
            float falloff=1.0-d2/dir.w;
            gain=falloff*falloff/(d2+energy.w*energy.w+0.015);
            vec2 cone=f[35+i*4].xy;
            if(p.w==2.0) gain*=smoothstep(cone.y,cone.x,dot(-l,dir.xyz));
            if(p.w==3.0) gain*=sat(dot(-l,dir.xyz))*cone.x*cone.y;
        }
        float nl=sat(dot(normal,l));
        if(nl<=0.0) continue;
        vec3 h=normalize(l+v);
        float nh=sat(dot(normal,h));
        float d=1.0+(a2-1.0)*nh*nh;
        float distribution=a2/max(0.00001,d*d);
        float k=(rough+1.0)*(rough+1.0)*0.125;
        float masking=mix(sat(dot(normal,v)),1.0,k)*mix(nl,1.0,k);
        vec3 spec=mix(f0,vec3(1.0),pow(1.0-sat(dot(v,h)),5.0))*distribution/(4.0*masking);
        if(i==0) gain*=mix(0.08,1.0,visible);
        light+=(diffuse+spec)*energy.rgb*(gain*nl*0.31831);
    }
    vec3 grade=mix(vec3(1.0),vec3(0.56,0.73,0.96),clouds)+vec3(0.51,0.69,0.9)*flash;
    vec3 linearRGB=light*grade+emission.rgb;
    return sqrt(linearRGB/(0.81+linearRGB));
}
void main() {
    vec3 toEye=orthographic?-forwardDir:normalize(eye-world);
    vec3 normal=normalize(n);
    float shadow=visibility(normal);
    vec3 lit=surface.y!=0?liquid(world,normal,toEye,surface.y,shadow):illuminate(normal,toEye,shadow);
    float haze=1.0-exp(-fog*max(0.0,length(eye-world)-2.6));
    result=vec4(mix(lit,horizon,haze)*materialOpacity,materialOpacity);
}
