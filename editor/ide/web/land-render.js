import {tr,el,log} from './core.js'
import {contextEvents,program,shadow} from './preview-gl.js'
import {geometry,stride} from './land-mesh.js'
import {camera} from './land-space.js'
import {walkTexture} from './land-walk-view.js'

const size=1024
const vertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 n;
layout(location=2) in vec3 color;
layout(location=3) in float weight;
layout(location=4) in vec2 properties;
uniform mat3 camera,light;
uniform vec3 focus,center;
uniform bool writeDepth;
out vec3 point,normal,albedo,uvw;
out float mask;
out vec2 surface;
void main(){
    vec3 sun=(pos-center)*light;
    gl_Position=vec4(writeDepth?sun:(pos-focus)*camera,1.);
    point=pos;
    normal=normalize(n);
    albedo=color;
    mask=weight;
    surface=properties;
    uvw=sun*.5+.5;
}`
const depth=`#version 300 es
precision highp float;
void main(){}`
const fragment=`#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 point,normal,albedo,uvw;
in float mask;
in vec2 surface;
uniform vec3 eye;
uniform sampler2DShadow map;
uniform vec3 sun;
uniform bool grid,weights,plan,showWalk;
uniform sampler2D traversable;
uniform float span;
out vec4 outColor;
float shadow(float bias){
    if(any(lessThan(uvw,vec3(0)))||any(greaterThan(uvw,vec3(1))))return 1.;
    vec3 p=uvw-vec3(0.,0.,bias);
    vec3 s=vec3(.65/1024.,0.,0.);
    return .25*(texture(map,p+s)+texture(map,p-s)+texture(map,p+s.yxz)+texture(map,p-s.yxz));
}
void main(){
    vec3 N=normalize(normal);
    float incidence=max(0.,dot(N,sun));
    float visibility=plan?1.:shadow(.00045+.0007*(1.-incidence));
    vec3 sky=mix(vec3(.15,.12,.1),vec3(.45,.51,.6),N.y*.5+.5);
    vec3 rgb=albedo*(sky+vec3(1.1,.998,.82)*visibility*incidence);
    if(mask< -1.5){
        vec2 p=point.xz/span;
        float wave=sin(p.x*35.+9.*p.y)*sin(p.y*131.+.6*sin(41.*p.x));
        rgb=mix(rgb,albedo*vec3(1.1,1.38,1.36),.23+.22*wave);
    }
    if(mask>=0.){
        vec3 h=normalize(eye+sun);
        float rough=clamp(surface.x,.07,1.);
        float metal=clamp(surface.y,0.,1.);
        float gloss=2./pow(rough,4.);
        float lobe=pow(clamp(dot(N,h),0.,1.),gloss)*(.125*gloss+.25);
        vec3 f0=mix(vec3(.04),albedo,metal);
        vec3 specular=f0+(1.-f0)*pow(1.-clamp(dot(h,eye),0.,1.),5.);
        rgb=rgb*(1.-metal)+specular*(visibility*incidence*lobe+sky*(1.-rough*.7));
        if(weights)rgb=mix(vec3(.03,.036,.046),vec3(.12,.8,.51),mask)*(.65+.35*incidence);
        if(showWalk){
            float passable=texture(traversable,point.xz/span+.5).r;
            vec3 tint=mix(vec3(.085,.078,.085),vec3(.014,.77,.53),passable);
            rgb=mix(rgb,tint,.32+.28*passable);
        }
        if(grid){
            vec2 uv=point.xz/span*16.;
            vec2 d=abs(fract(uv+.5)-.5)/max(fwidth(uv),vec2(.00001));
            float line=1.-smoothstep(0.,1.,min(d.x,d.y));
            rgb=mix(rgb,vec3(.88,.94,.97),.24*line);
        }
    }
    outColor=vec4(pow(max(rgb,vec3(0.)),vec3(1./2.2)),1.);
}`

function pipeline(gl){
    const light=program(gl,vertex,depth),view=program(gl,vertex,fragment),map=shadow(gl,size)
    const walk=walkTexture(gl)
    const vertices=gl.createBuffer(),indices=gl.createBuffer(),array=gl.createVertexArray()
    gl.bindVertexArray(array)
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices)
    for(const [i,size] of [3,3,3,1,2].entries()){
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i,size,gl.FLOAT,false,stride*4,i===4?40:i*12)
    }
    gl.enable(gl.DEPTH_TEST)
    gl.clearColor(0,0,0,0)
    let before,shape,sun,shadowCount,water
    function pass(v,c,depth,count){
        const {program,u}=depth?light:view
        gl.useProgram(program)
        gl.bindFramebuffer(gl.FRAMEBUFFER,depth?map.fb:null)
        gl.viewport(0,0,depth?size:gl.canvas.width,depth?size:gl.canvas.height)
        gl.clear(gl.DEPTH_BUFFER_BIT|(depth?0:gl.COLOR_BUFFER_BIT))
        gl.bindTexture(gl.TEXTURE_2D,depth?null:map.tex)
        gl.uniformMatrix3fv(u('light'),false,sun.matrix)
        gl.uniform3fv(u('center'),sun.focus)
        gl.uniform1i(u('writeDepth'),depth)
        if(!depth){
            gl.uniformMatrix3fv(u('camera'),false,c.matrix)
            gl.uniform3fv(u('focus'),c.focus)
            gl.uniform3fv(u('sun'),sun.front)
            gl.uniform3fv(u('eye'),c.front)
            walk.bind(u,v.walk.data)
            gl.uniform1i(u('grid'),v.grid)
            gl.uniform1i(u('weights'),v.tool==='density')
            gl.uniform1i(u('plan'),v.camera.plan)
            gl.uniform1f(u('span'),v.gridData.span)
        }
        gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0)
    }
    function draw(v,c){
        if(before!==v.gridData||water!==v.water){
            before=v.gridData
            water=v.water
            const data=v.preview??v.data
            shape=geometry(data,before,v.plots,water?data.water:null)
            sun=camera(before,{yaw:-.87,pitch:.97,x:0,z:0,zoom:.86},size,size)
            gl.bufferData(gl.ARRAY_BUFFER,shape.vertices,gl.DYNAMIC_DRAW)
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,shape.indices,gl.DYNAMIC_DRAW)
            shadowCount=-1
        }
        const count=v.tool==='density'?shape.surface:v.showPlots?shape.count:shape.field
        if(!v.camera.plan&&shadowCount!==count){
            pass(v,c,true,count)
            shadowCount=count
        }
        pass(v,c,false,count)
    }
    return {draw,close(){
        for(const p of [light,view])gl.deleteProgram(p.program)
        walk.close()
        gl.deleteFramebuffer(map.fb)
        gl.deleteTexture(map.tex)
        gl.deleteBuffer(vertices)
        gl.deleteBuffer(indices)
        gl.deleteVertexArray(array)
    }}
}

/** Fall back to a paintable plan view if the browser loses its WebGL context. */
export function renderer(host,redraw){
    const canvas=el('canvas','land-scene')
    host.append(canvas)
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true})
    let device
    function setup(){
        try{if(gl)device=pipeline(gl)}catch(e){log(tr('地形视口 · ','Terrain viewport · ')+e.message,'warning')}
        host.dataset.backend=device?'webgl2':'canvas'
        canvas.hidden=!device
    }
    setup()
    const stop=contextEvents(canvas,()=>{
        device=null
        canvas.hidden=true
        host.dataset.backend='canvas'
        redraw()
    },()=>{setup();redraw()})
    return {
        ready:()=>!!device,
        draw(v,c,w,h){
            if(w!==canvas.width)canvas.width=w
            if(h!==canvas.height)canvas.height=h
            device?.draw(v,c)
        },
        close(){
            stop()
            device?.close()
            gl?.getExtension('WEBGL_lose_context')?.loseContext()
        }
    }
}
