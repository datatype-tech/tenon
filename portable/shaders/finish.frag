in vec2 tex;
out vec4 result;
uniform sampler2D frameColor;
uniform sampler2D frameDepth;

// Sample the resolved depth attachment, which includes the refracting water.
// The HUD is composited later and stays in focus.
float coc(vec2 point) {
    return (1.0/linearDepth(texture(frameDepth,point).r)-f[14].y)*f[14].x;
}
vec3 defocus(vec3 center) {
    if (f[14].x<=0.0) return center;
    float size=coc(tex);
    float radius=min(abs(size),min(14.0,resolution.y*0.022));
    if (radius<=0.65) return center;
    vec3 sum=center*center;
    float weight=1.0;
    vec2 v=vec2(1,0);
    for(int i=0;i<20;++i) {
        float d=radius*sqrt((float(i)+0.5)/20.0);
        vec2 uv=tex+v*d/resolution;
        v=mat2(-0.737369,-0.675490,0.675490,-0.737369)*v;
        float neighbor=coc(uv);
        float reach=size>0.0 && neighbor<size?radius:abs(neighbor);
        float amount=sat(reach-d+0.65);
        vec3 sampleColor=texture(frameColor,uv).rgb;
        sum+=sampleColor*sampleColor*amount;
        weight+=amount;
    }
    return mix(center,sqrt(sum/weight),sat(2.0*(radius-0.65)));
}
vec3 pixel(vec2 offset) { return texture(frameColor,tex+offset/resolution).rgb; }
float luma(vec3 c) { return dot(c,vec3(0.25,0.64,0.11)); }

// Trace each end of an edge at half a pixel toward the higher gradient.
// Stop on a corner, a change of polarity or a short isolated feature.
vec2 endpoint(vec2 origin,vec2 axis,float mid,float threshold) {
    vec2 stepUV=axis/resolution;
    float x=1.0;
    float d=0.0;
    for(int i=0;i<5;++i) {
        d=luma(texture(frameColor,origin+stepUV*x).rgb)-mid;
        if(abs(d)>threshold) return vec2(x,d);
        x+=float(i+1);
    }
    return vec2(x,0.0);
}
vec3 smoothContour(vec3 c,vec3 l,vec3 r,vec3 t,vec3 b) {
    float v=luma(c),a=luma(l),d=luma(r),u=luma(t),w=luma(b);
    float lo=min(v,min(min(a,d),min(u,w)));
    float hi=max(v,max(max(a,d),max(u,w)));
    float span=hi-lo;
    if(span<max(0.047,0.12*hi)) return c;
    float lu=luma(pixel(vec2(-1,1))),ru=luma(pixel(vec2(1,1)));
    float lb=luma(pixel(vec2(-1,-1))),rb=luma(pixel(vec2(1,-1)));
    float dx=2.0*abs(a+d-2.0*v)+abs(lu+ru-2.0*u)+abs(lb+rb-2.0*w);
    float dy=2.0*abs(u+w-2.0*v)+abs(lu+lb-2.0*a)+abs(ru+rb-2.0*d);
    vec2 normal=dx>dy?vec2(1,0):vec2(0,1);
    float p=dx>dy?d:u, q=dx>dy?a:w;
    if(abs(q-v)>abs(p-v)) {normal=-normal; p=q;}
    float mid=0.5*(p+v);
    vec2 origin=tex+0.5*normal/resolution;
    vec2 left=endpoint(origin,-normal.yx,mid,0.23*abs(p-v));
    vec2 right=endpoint(origin,normal.yx,mid,0.23*abs(p-v));
    vec2 closest=left.x<right.x?left:right;
    float edge=closest.y*(v-mid)<0.0?0.5-closest.x/(left.x+right.x):0.0;
    float avg=(2.0*(a+d+u+w)+lu+ru+lb+rb)/12.0;
    float k=smoothstep(0.0,1.0,abs(avg-v)/span);
    return pixel(normal*max(edge,0.57*k*k));
}
vec3 light(vec3 c) {
    float x=smoothstep(0.78,1.0,max(max(c.r,c.g),c.b));
    return x*c*c;
}
// Match native/filmic.h. Roll the highlights off in luminance, then fit
// chroma into display gamut before the sRGB transfer function.
vec3 filmicDisplay(vec3 c) {
    float y=dot(c,vec3(0.2126,0.7152,0.0722));
    float gain=(1.92*y+0.10)/(y*(1.92*y+1.10)+0.175);
    float value=y*gain;
    float room=max(0.0,1.0-value);
    float delta=max(c.r,max(c.g,c.b))*gain-value;
    float chroma=1.0;
    if(delta>0.55*room) {
        float excess=delta-0.55*room;
        float span=0.45*room;
        chroma=(0.55*room+span*excess/(span+excess))/delta;
    }
    vec3 mapped=max(vec3(0.0),mix(vec3(value),c*gain,chroma));
    return mix(12.92*mapped,1.055*pow(mapped,vec3(1.0/2.4))-0.055,step(0.0031308,mapped));
}

vec3 grade(vec3 color) {
    vec4 curve=f[160], tint=f[161];
    if(tint.z>0.0) {
        vec3 sum=vec3(0.0);
        vec2 v=vec2(1.0,0.0);
        for(int i=0;i<12;i++) {
            float r=sqrt((float(i)+0.5)/12.0)*(3.0+resolution.y*0.019);
            sum+=light(pixel(v*r));
            v=mat2(-0.737369,-0.675490,0.675490,-0.737369)*v;
        }
        color+=(1.0-color)*sum*(tint.z*0.43/12.0);
    }
    vec3 square=clamp(color*color,0.0,1.0);
    vec3 c=tint.w>1.5 ? 0.81*square/max(1.0-square,vec3(1.0/255.0)) : square/(1.1-square);
    c*=vec3(tint.x,1.0,tint.y);
    float y=dot(c,vec3(0.2126,0.7152,0.0722));
    vec2 p=2.0*tex-1.0;
    float edge=1.0-curve.w*smoothstep(0.085,1.68,dot(p,p));
    float gain=curve.x*edge*pow(clamp(y/0.18,0.001,1000.0),curve.y);
    c=max(vec3(0.0),mix(vec3(y),c,curve.z))*gain;
    return tint.w>1.5?filmicDisplay(c):sqrt(1.1*c/(1.0+c));
}
void main() {
    vec3 c=pixel(vec2(0)),l=pixel(vec2(-1,0)),r=pixel(vec2(1,0));
    vec3 b=pixel(vec2(0,-1)),t=pixel(vec2(0,1));
    vec3 color=defocus(smoothContour(c,l,r,t,b));
    vec3 blur=light(l)+light(r)+light(b)+light(t);
    vec2 delta=vec2(1.45,1.45);
    for(int i=0;i<4;i++) {
        blur+=light(pixel(delta));
        delta=vec2(-delta.y,delta.x);
    }
    if(f[14].w>0.0 && fog>0.0)
        color=scattering(color,tex,linearDepth(texture(frameDepth,tex).r));
    color+=(1.0-color)*blur*0.024;
    if(f[161].w>0.5) color=grade(color);
    result=vec4(color,1.0);
}
