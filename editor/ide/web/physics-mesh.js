import {unit} from './physics-space.js'

/** The shader offsets each base vertex along its normal. One rounded mesh
 * covers every capsule and sphere, the other covers chamfered boxes. */
export function geometry(box){
    const vertices=[]
    function patch(x,y,vertex){
        for(let i=0;i<x;i++)for(let j=0;j<y;j++){
            const a=vertex(i,j),b=vertex(i+1,j),c=vertex(i+1,j+1),d=vertex(i,j+1)
            vertices.push(...a,...b,...c,...a,...c,...d)
        }
    }
    if(box==='plane'){
        patch(1,1,(i,j)=>[i*2-1,0,j*2-1,0,1,0])
    }else if(box){
        for(let k=0;k<3;k++)for(const side of [-1,1])patch(3,3,(i,j)=>{
            const a=[0,0,0]
            a[k]=side
            a[(k+1)%3]=[-1,-.5,.5,1][i]
            a[(k+2)%3]=[-1,-.5,.5,1][j]
            return [...a.map(Math.sign),...unit(a.map(x=>Math.abs(x)===1?x:0))]
        })
    }else patch(32,21,(i,j)=>{
        const u=Math.PI*i/16,t=Math.PI*((j>10?j-1:j)-10)/20
        return [0,j<=10?-1:1,0,Math.cos(t)*Math.cos(u),Math.sin(t),Math.cos(t)*Math.sin(u)]
    })
    return new Float32Array(vertices)
}

export const vertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
uniform vec3 center,extent;
uniform vec4 rotation;
uniform float radius;
uniform vec3 eye,right,up,forward,target;
uniform vec2 focal;
uniform float scale;
uniform bool shadowPass;
out vec3 world,N,map;
const vec3 sun=normalize(vec3(.42,1.,.68));
vec3 rotate(vec3 v){
    return v+2.*cross(rotation.xyz,cross(rotation.xyz,v)+rotation.w*v);
}
void main(){
    N=rotate(normal);
    world=center+rotate(position*max(vec3(0.),extent-radius)+radius*normal);
    vec3 u=normalize(cross(sun,vec3(0.,1.,0.))),v=cross(sun,u);
    vec3 delta=(world-target)/scale;
    vec3 light=vec3(dot(delta,u),dot(delta,v),-.5*dot(delta,sun));
    map=light*.5+.5;
    vec3 offset=world-eye;
    float z=dot(offset,forward),near=max(.001,.0005*scale),far=2000.*scale;
    vec2 xy=vec2(dot(offset,right),dot(offset,up))*focal;
    gl_Position=shadowPass?vec4(light,1.):vec4(xy,(far+near)/(far-near)*z-2.*near*far/(far-near),z);
}`

export const fragment=`#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 world,N,map;
uniform vec3 eye,albedo,target;
uniform int selected;
uniform float scale;
uniform bool grid,shadowPass;
uniform sampler2DShadow shadows;
out vec4 result;
const vec3 light=normalize(vec3(.42,1.,.68));
float shadow(float k){
    if(any(lessThan(map,vec3(.002)))||any(greaterThan(map,vec3(.998))))return 1.;
    float value=0.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)
        value+=texture(shadows,map+vec3(vec2(i,j)/1024.,-.00032-.001*(1.-k)));
    return value/9.;
}
float lines(float cell){
    vec2 q=world.xz/cell;
    vec2 width=fwidth(q);
    vec2 edge=abs(fract(q-.5)-.5)/max(width,vec2(.00001));
    return (1.-min(min(edge.x,edge.y),1.))*(1.-smoothstep(.35,.75,max(width.x,width.y)));
}
void main(){
    if(shadowPass){result=vec4(1.);return;}
    vec3 n=normalize(N),v=normalize(eye-world);
    float diffuse=max(dot(n,light),0.);
    float lit=shadow(diffuse);
    vec3 ambient=mix(vec3(.10,.09,.09),vec3(.46,.58,.75),n.y*.5+.5);
    vec3 base=albedo*albedo;
    if(grid){
        float size=pow(10.,floor(log(scale*.4)/log(10.)));
        float g=lines(size)+.32*lines(size*.2);
        base+=vec3(.027,.035,.046)*g;
    }
    vec3 c=base*(ambient+diffuse*lit*vec3(1.03,.91,.80));
    vec3 h=normalize(light+v);
    c+=lit*pow(max(dot(h,n),0.),58.)*vec3(.46,.44,.4);
    vec3 r=reflect(-v,n);
    float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
    c+=vec3(.15,.22,.32)*pow(max(r.y,0.),5.)*(rim+.065);
    if(selected>0)c+=vec3(.54,.18,.04)*(.12+rim);
    if(grid)c=mix(c,vec3(.012,.016,.025),smoothstep(1.2,4.,length(world.xz-target.xz)/scale));
    result=vec4(sqrt(max(vec3(0.),c/(.82+.32*c))),1.);
}`
