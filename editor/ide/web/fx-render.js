import * as shaders from './fx-shaders.js'
import {tr,el} from './core.js'
import {software} from './fx-software.js'

const sub=(a,b)=>a.map((n,i)=>n-b[i])
const unit=v=>v.map(n=>n/Math.max(1e-10,Math.hypot(...v)))
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]

function program(gl,vertex,fragment){
    const pipe=gl.createProgram()
    for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(kind)
        gl.shaderSource(shader,source)
        gl.compileShader(shader)
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
        gl.attachShader(pipe,shader)
        gl.deleteShader(shader)
    }
    gl.linkProgram(pipe)
    if(!gl.getProgramParameter(pipe,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pipe))
    const loc=name=>gl.getUniformLocation(pipe,name)
    const size=loc('size'),basis=loc('basis'),eye=loc('eye'),ground=loc('ground'),grid=loc('grid')
    function bind(v){
        const p=v.camera.pos
        const z=unit(sub(v.camera.target,p)),x=unit(cross(z,[0,1,0])),y=cross(x,z)
        gl.useProgram(pipe)
        gl.uniform2f(size,gl.drawingBufferWidth,gl.drawingBufferHeight)
        gl.uniformMatrix3fv(basis,false,[...x,...y,...z])
        gl.uniform3fv(eye,p)
        gl.uniform1f(ground,v.data?.floor??-1e6)
        if(grid)gl.uniform1i(grid,+v.grid)
    }
    return {bind,release:()=>gl.deleteProgram(pipe)}
}

/** Accumulate additive optical depth and radiance in half float before tone mapping. */
function graphics(gl){
    const quad=program(gl,shaders.bounds,shaders.integrate)
    const display=program(gl,shaders.screen,shaders.present)
    const frame=gl.createFramebuffer(),texture=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,texture)
    for(const name of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,name,gl.CLAMP_TO_EDGE)
    for(const name of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,name,gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0)
    const instances=gl.createVertexArray(),buffer=gl.createBuffer()
    gl.bindVertexArray(instances)
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,512*14*4,gl.DYNAMIC_DRAW)
    for(let i=0;i<3;i++){
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i,4,gl.FLOAT,false,56,8+i*16)
        gl.vertexAttribDivisor(i,1)
    }
    gl.bindVertexArray(null)
    let width=0,height=0
    function draw(v,data){
        if(gl.isContextLost())return
        gl.bindFramebuffer(gl.FRAMEBUFFER,frame)
        if(width!==gl.drawingBufferWidth||height!==gl.drawingBufferHeight){
            width=gl.drawingBufferWidth;height=gl.drawingBufferHeight
            gl.viewport(0,0,width,height)
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,width,height,0,gl.RGBA,gl.HALF_FLOAT,null)
            if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error(tr('不支持浮点粒子视口','Floating-point particle viewport unavailable'))
        }
        gl.clear(gl.COLOR_BUFFER_BIT)
        if(data.length){
            quad.bind(v)
            gl.bindVertexArray(instances)
            gl.bufferSubData(gl.ARRAY_BUFFER,0,data)
            gl.enable(gl.BLEND)
            gl.blendFunc(gl.ONE,gl.ONE)
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,data.length/14)
            gl.disable(gl.BLEND)
            gl.bindVertexArray(null)
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,null)
        display.bind(v)
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    }
    function close(){
        gl.deleteBuffer(buffer);gl.deleteVertexArray(instances)
        gl.deleteFramebuffer(frame);gl.deleteTexture(texture)
        quad.release();display.release()
    }
    return {draw,close}
}

/** The canvas owns its context. Releasing it keeps repeated tab switches inexpensive. */
export function renderer(stage,refresh){
    let canvas=el('canvas','fx-viewport')
    let gpu=canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false,powerPreference:'low-power'})
    let device
    if(gpu?.getExtension('EXT_color_buffer_float')){
        try{device=graphics(gpu)}
        catch(error){console.warn(tr('粒子视口','Particle viewport'),error)}
    }
    if(!device){
        gpu?.getExtension('WEBGL_lose_context')?.loseContext()
        gpu=null
        canvas=el('canvas','fx-viewport')
        device=software(canvas)
    }
    canvas.dataset.renderer=gpu?'WebGL2':'Canvas'
    canvas.setAttribute('aria-label',tr('粒子系统预览','Particle preview'))
    stage.prepend(canvas)
    const lost=e=>e.preventDefault()
    const restored=()=>{device=graphics(gpu);refresh()}
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',restored)
    const size=new ResizeObserver(refresh)
    size.observe(stage)
    function draw(v,data){
        const w=canvas.clientWidth,h=canvas.clientHeight
        if(!w||!h)return
        const scale=Math.min(devicePixelRatio,2,Math.sqrt(1100000/(w*h)))
        const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale))
        if(canvas.width!==width)canvas.width=width
        if(canvas.height!==height)canvas.height=height
        device.draw(v,data)
    }
    function close(){
        size.disconnect()
        canvas.removeEventListener('webglcontextlost',lost)
        canvas.removeEventListener('webglcontextrestored',restored)
        device.close()
        gpu?.getExtension('WEBGL_lose_context')?.loseContext()
    }
    return {draw,close,canvas}
}
