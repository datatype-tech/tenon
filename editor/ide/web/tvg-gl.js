import {contextEvents,program} from './preview-gl.js'
import {softwareTVG} from './tvg-raster.js'

const vertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 label;
uniform vec3 rightAxis,upAxis,backAxis;
uniform vec4 camera;
out vec3 P,N,edge;
flat out vec2 info;
void main(){
    P=position;
    N=normal;
    edge=vec3(gl_VertexID%3==0,gl_VertexID%3==1,gl_VertexID%3==2);
    info=label;
    float z=camera.x-dot(position,backAxis);
    vec2 plane=vec2(dot(position,rightAxis),dot(position,upAxis))/camera.yz;
    float a=camera.w+0.01,b=camera.w-0.01;
    gl_Position=vec4(plane,(a*z-0.02*camera.w)/b,z);
}`

const fragment=`#version 300 es
precision highp float;
precision highp int;
in vec3 P,N,edge;
flat in vec2 info;
uniform float levels,distanceToEye;
uniform vec3 backAxis;
uniform int mode,selected;
out vec4 pixel;
void main(){
    int id=int(info.x);
    if(mode==4){
        int key=id+1;
        pixel=vec4(float(key&255)/255.0,float(key>>8)/255.0,0.0,1.0);
        return;
    }
    vec3 n=dot(N,N)>1e-12?normalize(N):normalize(cross(dFdx(P),dFdy(P)));
    vec3 v=normalize(distanceToEye*backAxis-P);
    if(dot(n,v)<0.0)n=-n;
    vec3 light=normalize(vec3(-0.55,0.85,0.6));
    float sun=max(0.0,dot(n,light));
    float gloss=pow(max(0.0,dot(n,normalize(v+light))),38.0);
    float rim=pow(1.0-clamp(dot(n,v),0.0,1.0),3.0);
    vec3 base=vec3(0.8,0.78,0.73);
    if(mode==1)base=0.62+0.32*cos(6.2831853*(vec3(0.07,0.36,0.58)+info.x*0.61803399));
    if(mode==2){
        float depth=info.y/levels;
        vec3 cold=vec3(0.055,0.15,0.87),middle=vec3(0.03,0.76,0.47),deep=vec3(1.0,0.19,0.045);
        float t=depth*depth*2.0;
        base=t<1.0?mix(cold,middle,t):mix(middle,deep,t-1.0);
    }
    vec3 fill=vec3(0.22,0.27,0.34)+vec3(0.14,0.16,0.2)*n.y;
    vec3 color=base*(fill+vec3(0.98,0.9,0.82)*sun)+0.19*gloss+rim*vec3(0.16,0.21,0.26);
    if(mode==3){
        vec3 e=smoothstep(vec3(0.0),1.12*fwidth(edge),edge);
        color=mix(vec3(0.07,0.09,0.12),color,min(min(e.x,e.y),e.z));
    }
    if(selected==id)color=mix(color,vec3(1.0,0.37,0.11),0.72);
    else if(selected>=0)color*=0.53;
    pixel=vec4(sqrt(max(color,vec3(0.0))),1.0);
}`

/** Upload only when the selected pages change. Picking uses the visible depth buffer
 * and a compact two-byte page number. Zero denotes the background.
 */
export function tvgRenderer(canvas,depth,lost,restore){
    const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:false})
    if(!gl)return softwareTVG(canvas,depth)
    const shader=program(gl,vertex,fragment),loc=shader.u
    const stop=contextEvents(canvas,lost,restore)
    const buffer=gl.createBuffer()
    let count=0
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    for(let i=0;i<3;i++){
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i,i===2?2:3,gl.FLOAT,false,32,i*12)
    }
    gl.enable(gl.DEPTH_TEST)
    gl.disable(gl.DITHER)
    gl.useProgram(shader.program)
    gl.uniform1f(loc('levels'),Math.max(1,depth))
    /** Use one single-sampled pixel for picking. MSAA edge colors can blend adjacent IDs. */
    const target=gl.createFramebuffer()
    function attachment(id,format){
        const buffer=gl.createRenderbuffer()
        gl.bindRenderbuffer(gl.RENDERBUFFER,buffer)
        gl.renderbufferStorage(gl.RENDERBUFFER,format,1,1)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,id,gl.RENDERBUFFER,buffer)
        return buffer
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,target)
    const rgba=attachment(gl.COLOR_ATTACHMENT0,gl.RGBA8)
    const depthBuffer=attachment(gl.DEPTH_ATTACHMENT,gl.DEPTH_COMPONENT24)
    const complete=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    function draw(view,mode,selected=-1,x=0,y=0){
        gl.viewport(-x,-y,canvas.width,canvas.height)
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
        for(const name of ['right','up','back'])gl.uniform3fv(loc(name+'Axis'),view[name])
        gl.uniform4f(loc('camera'),view.distance,view.horizontal,view.vertical,view.far)
        gl.uniform1f(loc('distanceToEye'),view.distance)
        gl.uniform1i(loc('mode'),mode)
        gl.uniform1i(loc('selected'),selected)
        gl.drawArrays(gl.TRIANGLES,0,count)
    }
    return {gpu:true,draw,
        update(data){
            gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW)
            if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL')
            count=data.length/8
        },
        pick(view,x,y){
            if(!complete||gl.isContextLost())return -1
            gl.bindFramebuffer(gl.FRAMEBUFFER,target)
            try{
                draw(view,4,-1,x,canvas.height-y-1)
                const value=new Uint8Array(4)
                gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,value)
                return value[0]+value[1]*256-1
            }finally{
                gl.bindFramebuffer(gl.FRAMEBUFFER,null)
            }
        },
        close(){
            stop()
            gl.deleteRenderbuffer(rgba)
            gl.deleteRenderbuffer(depthBuffer)
            gl.deleteFramebuffer(target)
            gl.deleteBuffer(buffer)
            gl.deleteProgram(shader.program)
        }
    }
}
